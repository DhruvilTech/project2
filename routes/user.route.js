const express = require("express");
const router = express.Router();
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const User = require("../model/User");
const Event = require("../model/Event");
const Resource = require("../model/Resource");
const Admin = require("../model/Admin");

const JWT_SECRET = process.env.JWT_SECRET || "your-super-secret-jwt-key-change-this-in-production";

// Middleware to check if user is logged in
const isLoggedIn = (req, res, next) => {
  const token = req.cookies.token;
  if (!token) {
    return res.redirect("/signin");
  }
  try {
    jwt.verify(token, JWT_SECRET);
    next();
  } catch (err) {
    res.redirect("/signin");
  }
};

// Middleware to get current user from token
const getCurrentUser = async (req, res, next) => {
  const token = req.cookies.token;
  if (!token) {
    req.user = null;
    return next();
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.userId).select("-passwordHash");
    req.user = user;
    next();
  } catch (err) {
    req.user = null;
    next();
  }
};

// ================= HOME =================
router.get("/", (req, res) => {
  const token = req.cookies.token;
  let isLoggedIn = false;

  if (token) {
    try {
      jwt.verify(token, JWT_SECRET);
      isLoggedIn = true;
    } catch (err) {
      isLoggedIn = false;
    }
  }

  res.render("home", { isLoggedIn });
});

// ================= AUTH PAGES =================
router.get("/signin", (req, res) => {
  res.render("signin");
});

router.get("/signup", (req, res) => {
  res.render("signup");
});

// ================= SIGNUP =================
router.post("/signup", async (req, res) => {
  try {
    const { pnr, username, email, year, password } = req.body;

    if (!pnr || !username || !email || !year || !password) {
      return res.status(400).json({ success: false, message: "All fields required" });
    }

    if (!/^\d{10}$/.test(pnr.trim())) {
      return res.status(400).json({ success: false, message: "PNR must be 10 digits" });
    }

    const existingUser = await User.findOne({
      $or: [{ pnr: pnr.trim() }, { email: email.trim().toLowerCase() }],
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "PNR or Email already registered",
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const newUser = new User({
      pnr: pnr.trim(),
      username: username.trim(),
      email: email.trim().toLowerCase(),
      year: Number(year),
      passwordHash,
    });

    await newUser.save();

    res.status(201).json({
      success: true,
      message: "Account created successfully",
      redirect: "/signin",
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// ================= SIGNIN =================
router.post("/signin", async (req, res) => {
  try {
    const { pnr, password } = req.body;

    if (!pnr || !password) {
      return res.status(400).json({ success: false, message: "PNR & password required" });
    }

    const user = await User.findOne({ pnr: pnr.trim() });
    if (!user) {
      return res.status(401).json({ success: false, message: "Invalid credentials" });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: "Invalid credentials" });
    }

    const token = jwt.sign(
      { userId: user._id, pnr: user.pnr },
      JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.cookie("token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json({ success: true, redirect: "/" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// ================= LOGOUT =================
router.get("/logout", (req, res) => {
  res.clearCookie("token");
  res.redirect("/");
});

// ================= USER PAGES (Requires Login) =================

/**
 * GET /events - Events page for logged-in users
 */
router.get("/events", isLoggedIn, async (req, res) => {
  try {
    const events = await Event.find()
      .populate("createdBy", "username email")
      .sort({ date: -1 });

    res.render("user/events", { events });
  } catch (err) {
    console.error("Events page error:", err);
    res.status(500).send("Server error");
  }
});

/**
 * GET /resources - Resources page for logged-in users
 */
router.get("/resources", isLoggedIn, async (req, res) => {
  try {
    const resources = await Resource.find()
      .populate("createdBy", "username email")
      .sort({ createdAt: -1 });

    res.render("user/resources", { resources });
  } catch (err) {
    console.error("Resources page error:", err);
    res.status(500).send("Server error");
  }
});

/**
 * GET /team - Team members page for logged-in users
 */
router.get("/team", isLoggedIn, async (req, res) => {
  try {
    // Get all team heads
    const teamHeads = await Admin.find({ isHead: true, approved: true })
      .select("-password")
      .sort({ createdAt: -1 });

    // Get all team members by team
    const webTeam = await Admin.find({ team: "Web", approved: true, isHead: false })
      .select("-password")
      .sort({ createdAt: -1 });

    const designTeam = await Admin.find({ team: "Design", approved: true, isHead: false })
      .select("-password")
      .sort({ createdAt: -1 });

    const managementTeam = await Admin.find({ team: "Management", approved: true, isHead: false })
      .select("-password")
      .sort({ createdAt: -1 });

    res.render("user/team", {
      teamHeads,
      webTeam,
      designTeam,
      managementTeam,
    });
  } catch (err) {
    console.error("Team page error:", err);
    res.status(500).send("Server error");
  }
});

// ================= PROFILE (Requires Login) =================

/**
 * GET /profile - View user profile
 */
router.get("/profile", isLoggedIn, async (req, res) => {
  try {
    const token = req.cookies.token;
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.userId).select("-passwordHash");

    if (!user) {
      return res.redirect("/signin");
    }

    res.render("user/profile", { user, error: null, success: null });
  } catch (err) {
    console.error("Profile page error:", err);
    res.redirect("/signin");
  }
});

/**
 * GET /profile/edit - Edit profile form
 */
router.get("/profile/edit", isLoggedIn, async (req, res) => {
  try {
    const token = req.cookies.token;
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.userId).select("-passwordHash");

    if (!user) {
      return res.redirect("/signin");
    }

    res.render("user/profile-edit", { user, error: null });
  } catch (err) {
    console.error("Edit profile page error:", err);
    res.redirect("/signin");
  }
});

/**
 * POST /profile/edit - Update user profile
 */
router.post("/profile/edit", isLoggedIn, async (req, res) => {
  try {
    const token = req.cookies.token;
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.userId);

    if (!user) {
      return res.redirect("/signin");
    }

    const { username, email, year } = req.body;

    // Validation
    if (!username || !email || !year) {
      return res.render("user/profile-edit", {
        user: await User.findById(user._id).select("-passwordHash"),
        error: "All fields are required",
      });
    }

    // Check if email is already taken by another user
    const existingUser = await User.findOne({
      email: email.trim().toLowerCase(),
      _id: { $ne: user._id },
    });

    if (existingUser) {
      return res.render("user/profile-edit", {
        user: await User.findById(user._id).select("-passwordHash"),
        error: "Email is already registered to another account",
      });
    }

    // Validate year
    const yearNum = Number(year);
    if (isNaN(yearNum) || yearNum < 1 || yearNum > 4) {
      return res.render("user/profile-edit", {
        user: await User.findById(user._id).select("-passwordHash"),
        error: "Year must be between 1 and 4",
      });
    }

    // Update user
    user.username = username.trim();
    user.email = email.trim().toLowerCase();
    user.year = yearNum;

    await user.save();

    res.render("user/profile", {
      user: await User.findById(user._id).select("-passwordHash"),
      error: null,
      success: "Profile updated successfully!",
    });
  } catch (err) {
    console.error("Update profile error:", err);
    const token = req.cookies.token;
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.userId).select("-passwordHash");
    res.render("user/profile-edit", {
      user,
      error: "Server error. Please try again.",
    });
  }
});

/**
 * GET /profile/change-password - Change password form
 */
router.get("/profile/change-password", isLoggedIn, async (req, res) => {
  try {
    const token = req.cookies.token;
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.userId).select("-passwordHash");

    if (!user) {
      return res.redirect("/signin");
    }

    res.render("user/change-password", { user, error: null, success: null });
  } catch (err) {
    console.error("Change password page error:", err);
    res.redirect("/signin");
  }
});

/**
 * POST /profile/change-password - Update password
 */
router.post("/profile/change-password", isLoggedIn, async (req, res) => {
  try {
    const token = req.cookies.token;
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.userId);

    if (!user) {
      return res.redirect("/signin");
    }

    const { currentPassword, newPassword, confirmPassword } = req.body;

    // Validation
    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.render("user/change-password", {
        user: await User.findById(user._id).select("-passwordHash"),
        error: "All fields are required",
        success: null,
      });
    }

    // Verify current password
    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isMatch) {
      return res.render("user/change-password", {
        user: await User.findById(user._id).select("-passwordHash"),
        error: "Current password is incorrect",
        success: null,
      });
    }

    // Check if new password matches confirmation
    if (newPassword !== confirmPassword) {
      return res.render("user/change-password", {
        user: await User.findById(user._id).select("-passwordHash"),
        error: "New password and confirmation do not match",
        success: null,
      });
    }

    // Check password length
    if (newPassword.length < 6) {
      return res.render("user/change-password", {
        user: await User.findById(user._id).select("-passwordHash"),
        error: "Password must be at least 6 characters long",
        success: null,
      });
    }

    // Hash new password
    const passwordHash = await bcrypt.hash(newPassword, 10);

    // Update password
    user.passwordHash = passwordHash;
    await user.save();

    res.render("user/change-password", {
      user: await User.findById(user._id).select("-passwordHash"),
      error: null,
      success: "Password changed successfully!",
    });
  } catch (err) {
    console.error("Change password error:", err);
    const token = req.cookies.token;
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.userId).select("-passwordHash");
    res.render("user/change-password", {
      user,
      error: "Server error. Please try again.",
      success: null,
    });
  }
});

module.exports = router;
