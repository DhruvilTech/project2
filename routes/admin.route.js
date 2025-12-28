const express = require("express");
const router = express.Router();
const bcrypt = require("bcrypt");
const Admin = require("../model/Admin");
const Event = require("../model/Event");
const Resource = require("../model/Resource");
const User = require("../model/User");
const {
  uploadAdminPhoto,
  uploadEventImage,
  uploadResourceImage,
} = require("../config/cloudinary");

// ============================================================================
// MIDDLEWARE
// ============================================================================

/**
 * Check if admin is logged in (session-based)
 */
const isLoggedIn = (req, res, next) => {
  if (req.session && req.session.adminId) {
    return next();
  }
  return res.redirect("/admin/signin");
};

/**
 * Check if logged-in admin is a Team Head
 */
const isTeamHead = async (req, res, next) => {
  try {
    if (!req.session || !req.session.adminId) {
      return res.redirect("/admin/signin");
    }

    const admin = await Admin.findById(req.session.adminId);
    if (!admin || !admin.isHead) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Only Team Heads can perform this action.",
      });
    }

    req.admin = admin;
    next();
  } catch (err) {
    console.error("isTeamHead middleware error:", err?.message || String(err) || err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// ============================================================================
// AUTH ROUTES
// ============================================================================

/**
 * GET /admin/signin - Render admin signin page
 */
router.get("/admin/signin", (req, res) => {
  if (req.session && req.session.adminId) {
    return res.redirect("/admin/dashboard");
  }
  res.render("admin/signin", { error: null });
});

/**
 * GET /admin/signup - Disabled (redirect to signin)
 */
router.get("/admin/signup", (req, res) => {
  res.redirect("/admin/signin");
});

/**
 * POST /admin/signup - Disabled
 */
router.post("/admin/signup", (req, res) => {
  res.status(403).send("Admin signup is disabled. Only Team Heads can add team members.");
});

/**
 * POST /admin/login - Admin login
 * Only approved admins can login
 */
router.post("/admin/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.render("admin/signin", {
        error: "Email and password are required",
      });
    }

    // Find admin by email
    const admin = await Admin.findOne({ email: email.toLowerCase().trim() });
    if (!admin) {
      return res.render("admin/signin", {
        error: "Invalid email or password",
      });
    }

    // Check if admin is approved
    if (!admin.approved) {
      return res.render("admin/signin", {
        error: "Your account is pending approval from Team Head",
      });
    }

    // Verify password
    const isMatch = await bcrypt.compare(password, admin.password);
    if (!isMatch) {
      return res.render("admin/signin", {
        error: "Invalid email or password",
      });
    }

    // Create session
    req.session.adminId = admin._id;
    req.session.adminEmail = admin.email;
    req.session.adminName = admin.username;

    res.redirect("/admin/dashboard");
  } catch (err) {
    console.error("Login error:", err);
    res.render("admin/signin", {
      error: "Server error. Please try again.",
    });
  }
});

/**
 * GET /admin/logout - Destroy session and logout
 */
router.get("/admin/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error("Logout error:", err);
    }
    res.redirect("/admin/signin");
  });
});

// ============================================================================
// DASHBOARD
// ============================================================================

/**
 * GET /admin - Admin dashboard (redirects to /admin/dashboard)
 */
router.get("/admin", isLoggedIn, (req, res) => {
  res.redirect("/admin/dashboard");
});

/**
 * GET /admin/dashboard - Admin dashboard
 * Shows admin info and team members count
 */
router.get("/admin/dashboard", isLoggedIn, async (req, res) => {
  try {
    const admin = await Admin.findById(req.session.adminId);
    if (!admin) {
      req.session.destroy();
      return res.redirect("/admin/signin");
    }

    // Count team members in the same team
    const teamMembersCount = await Admin.countDocuments({
      team: admin.team,
      approved: true,
    });

    // Count events and resources created by this admin's team
    const eventsCount = await Event.countDocuments({
      createdBy: { $in: await Admin.find({ team: admin.team }).distinct("_id") },
    });

    const resourcesCount = await Resource.countDocuments({
      createdBy: { $in: await Admin.find({ team: admin.team }).distinct("_id") },
    });

    // Count total users (regular users, not admins)
    const userCount = await User.countDocuments();

    res.render("admin/dashboard", {
      admin,
      teamMembersCount,
      eventsCount,
      resourcesCount,
      userCount,
      isTeamHead: admin.isHead,
    });
  } catch (err) {
    console.error("Dashboard error:", err);
    res.status(500).send("Server error");
  }
});

// ============================================================================
// ADD TEAM MEMBER (Team Head Only)
// ============================================================================

/**
 * GET /admin/add-team-member - Render add team member form (Team Head only)
 */
router.get("/admin/add-team-member", isLoggedIn, isTeamHead, async (req, res) => {
  try {
    const currentAdmin = await Admin.findById(req.session.adminId);
    if (!currentAdmin) {
      req.session.destroy();
      return res.redirect("/admin/signin");
    }

    res.render("admin/add-team-member", {
      error: null,
      success: null,
      currentAdmin,
      isTeamHead: currentAdmin.isHead,
    });
  } catch (err) {
    console.error("Add team member page error:", err);
    res.status(500).send("Server error");
  }
});

/**
 * POST /admin/add-team-member - Add new team member (Team Head only)
 * Fields: username, email, password, team, linkedin, github, photo (file upload)
 */
router.post(
  "/admin/add-team-member",
  isLoggedIn,
  isTeamHead,
  (req, res, next) => {
    uploadAdminPhoto.single("photo")(req, res, (err) => {
      if (err) {
        console.error("File upload error:", err.message || String(err));
        // Continue to the route handler to show error message
        req.uploadError = err.message || "File upload failed. Please try again.";
      }
      next();
    });
  },
  async (req, res) => {
    try {
      const currentAdmin = await Admin.findById(req.session.adminId);
      if (!currentAdmin) {
        req.session.destroy();
        return res.redirect("/admin/signin");
      }

      // Handle multer/upload errors
      if (req.uploadError) {
        return res.render("admin/add-team-member", {
          error: req.uploadError,
          success: null,
          currentAdmin,
          isTeamHead: currentAdmin.isHead,
        });
      }

      const { username, email, password, team, linkedin, github, description } = req.body;

      // Validation
      if (!username || !email || !password || !team) {
        return res.render("admin/add-team-member", {
          error: "All required fields must be filled",
          success: null,
          currentAdmin,
          isTeamHead: currentAdmin.isHead,
        });
      }

      // Ensure team matches current admin's team
      if (team !== currentAdmin.team) {
        return res.render("admin/add-team-member", {
          error: "You can only add members to your own team",
          success: null,
          currentAdmin,
          isTeamHead: currentAdmin.isHead,
        });
      }

      // Check if email already exists
      const existingAdmin = await Admin.findOne({ email: email.toLowerCase() });
      if (existingAdmin) {
        return res.render("admin/add-team-member", {
          error: "Email already registered",
          success: null,
          currentAdmin,
          isTeamHead: currentAdmin.isHead,
        });
      }

      // Hash password
      const hashedPassword = await bcrypt.hash(password, 10);

      // Get photo URL from Cloudinary upload
      if (!req.file) {
        return res.render("admin/add-team-member", {
          error: "Profile photo is required",
          success: null,
          currentAdmin,
          isTeamHead: currentAdmin.isHead,
        });
      }

      const photoUrl = req.file.path;

      // Create new admin (approved=true automatically, isHead=false by default)
      const newAdmin = new Admin({
        username: username.trim(),
        email: email.toLowerCase().trim(),
        password: hashedPassword,
        team: team.trim(),
        photoUrl,
        linkedin: linkedin ? linkedin.trim() : '',
        github: github ? github.trim() : '',
        description: description ? description.trim() : '',
        approved: true, // Auto-approved when added by Team Head
        isHead: false,
      });

      await newAdmin.save();

      res.render("admin/add-team-member", {
        error: null,
        success: "Team member added successfully! They can now login.",
        currentAdmin,
        isTeamHead: currentAdmin.isHead,
      });
    } catch (err) {
      // Safe error logging - handle all error types
      let errorStr = "Unknown error";
      try {
        if (err instanceof Error) {
          errorStr = err.message || err.toString();
        } else if (typeof err === 'string') {
          errorStr = err;
        } else if (err && typeof err === 'object') {
          errorStr = err.message || err.toString() || JSON.stringify(err);
        }
      } catch (e) {
        errorStr = String(err);
      }
      
      console.error("Add team member error:", errorStr);
      if (err.stack) {
        console.error("Error stack:", err.stack);
      }
      
      let currentAdmin = null;
      try {
        currentAdmin = await Admin.findById(req.session.adminId);
      } catch (e) {
        console.error("Failed to fetch current admin:", e.message || e);
      }
      
      // Get a more specific error message
      let errorMessage = "Server error. Please try again.";
      if (err.code === 11000) {
        errorMessage = "Email already exists. Please use a different email.";
      } else if (err.name === "ValidationError") {
        const validationErrors = Object.values(err.errors || {}).map(e => e.message || String(e));
        errorMessage = validationErrors.length > 0 ? validationErrors.join(", ") : "Validation error occurred";
      } else if (err.message) {
        errorMessage = err.message;
      } else if (typeof err === 'string') {
        errorMessage = err;
      }
      
      res.render("admin/add-team-member", {
        error: errorMessage,
        success: null,
        currentAdmin: currentAdmin || {},
        isTeamHead: currentAdmin ? currentAdmin.isHead : false,
      });
    }
  }
);

// ============================================================================
// ADMIN MANAGEMENT (Only Team Head)
// ============================================================================

/**
 * GET /admin/users - View all admins
 * Team Head can approve/edit, others can only view
 */
router.get("/admin/users", isLoggedIn, async (req, res) => {
  try {
    const currentAdmin = await Admin.findById(req.session.adminId);
    if (!currentAdmin) {
      req.session.destroy();
      return res.redirect("/admin/signin");
    }

    // Get all admins in the same team
    const admins = await Admin.find({ team: currentAdmin.team })
      .select("-password")
      .sort({ createdAt: -1 });

    res.render("admin/users", {
      admins,
      currentAdmin,
      isTeamHead: currentAdmin.isHead,
    });
  } catch (err) {
    console.error("Users management error:", err);
    res.status(500).send("Server error");
  }
});

/**
 * POST /admin/users/:id/approve - Approve pending admin (Team Head only)
 */
router.post("/admin/users/:id/approve", isLoggedIn, isTeamHead, async (req, res) => {
  try {
    const { id } = req.params;
    const admin = await Admin.findById(id);

    if (!admin) {
      return res.status(404).json({ success: false, message: "Admin not found" });
    }

    // Check if admin is in the same team
    const currentAdmin = await Admin.findById(req.session.adminId);
    if (admin.team !== currentAdmin.team) {
      return res.status(403).json({
        success: false,
        message: "You can only approve admins in your team",
      });
    }

    admin.approved = true;
    await admin.save();

    res.json({ success: true, message: "Admin approved successfully" });
  } catch (err) {
    console.error("Approve admin error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

/**
 * POST /admin/users/:id/edit - Edit admin (Team Head only)
 */
router.post(
  "/admin/users/:id/edit",
  isLoggedIn,
  isTeamHead,
  uploadAdminPhoto.single("photo"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const { username, email, team, isHead, linkedin, github, description } = req.body;

      const admin = await Admin.findById(id);
      if (!admin) {
        return res.status(404).json({
          success: false,
          message: "Admin not found",
        });
      }

      // Check if admin is in the same team
      const currentAdmin = await Admin.findById(req.session.adminId);
      if (admin.team !== currentAdmin.team && team !== currentAdmin.team) {
        return res.status(403).json({
          success: false,
          message: "You can only edit admins in your team",
        });
      }

      // Update fields
      if (username) admin.username = username.trim();
      if (email) admin.email = email.toLowerCase().trim();
      if (team) admin.team = team.trim();
      if (isHead !== undefined) admin.isHead = isHead === "true";
      if (linkedin !== undefined) admin.linkedin = linkedin.trim();
      if (github !== undefined) admin.github = github.trim();
      if (description !== undefined) admin.description = description.trim();

      // Update photo if uploaded
      if (req.file) {
        admin.photoUrl = req.file.path;
      }

      await admin.save();

      res.json({ success: true, message: "Admin updated successfully" });
    } catch (err) {
      console.error("Edit admin error:", err);
      res.status(500).json({ success: false, message: "Server error" });
    }
  }
);

/**
 * POST /admin/users/:id/delete - Delete admin (Team Head only)
 */
router.post("/admin/users/:id/delete", isLoggedIn, isTeamHead, async (req, res) => {
  try {
    const { id } = req.params;

    // Prevent deleting yourself
    if (id === req.session.adminId.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot delete your own account",
      });
    }

    const admin = await Admin.findById(id);
    if (!admin) {
      return res.status(404).json({ success: false, message: "Admin not found" });
    }

    // Check if admin is in the same team
    const currentAdmin = await Admin.findById(req.session.adminId);
    if (admin.team !== currentAdmin.team) {
      return res.status(403).json({
        success: false,
        message: "You can only delete admins in your team",
      });
    }

    await Admin.findByIdAndDelete(id);
    res.json({ success: true, message: "Admin deleted successfully" });
  } catch (err) {
    console.error("Delete admin error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// ============================================================================
// EVENTS (Team Head can create, all can view)
// ============================================================================

/**
 * GET /admin/events - View all events
 */
router.get("/admin/events", isLoggedIn, async (req, res) => {
  try {
    const currentAdmin = await Admin.findById(req.session.adminId);
    if (!currentAdmin) {
      req.session.destroy();
      return res.redirect("/admin/signin");
    }

    // Get all events created by admins in the same team
    const teamAdminIds = await Admin.find({ team: currentAdmin.team }).distinct("_id");
    const events = await Event.find({ createdBy: { $in: teamAdminIds } })
      .populate("createdBy", "username email")
      .sort({ createdAt: -1 });

    res.render("admin/events", {
      events,
      isTeamHead: currentAdmin.isHead,
      currentAdmin,
    });
  } catch (err) {
    console.error("Events list error:", err);
    res.status(500).send("Server error");
  }
});

/**
 * GET /admin/events/new - Render create event form (Team Head only)
 */
router.get("/admin/events/new", isLoggedIn, isTeamHead, async (req, res) => {
  try {
    const currentAdmin = await Admin.findById(req.session.adminId);
    res.render("admin/event-form", { 
      event: null, 
      error: null,
      isTeamHead: currentAdmin ? currentAdmin.isHead : false,
      currentAdmin: currentAdmin || {},
    });
  } catch (err) {
    res.render("admin/event-form", { 
      event: null, 
      error: null,
      isTeamHead: false,
      currentAdmin: {},
    });
  }
});

/**
 * POST /admin/events - Create new event (Team Head only)
 */
router.post(
  "/admin/events",
  isLoggedIn,
  isTeamHead,
  uploadEventImage.single("image"),
  async (req, res) => {
    try {
      const { title, description, googleFormLink, date } = req.body;

      if (!title || !description || !googleFormLink || !date) {
        return res.render("admin/event-form", {
          event: null,
          error: "All fields are required",
        });
      }

      if (!req.file) {
        return res.render("admin/event-form", {
          event: null,
          error: "Event image is required",
        });
      }

      const newEvent = new Event({
        title: title.trim(),
        description: description.trim(),
        imageUrl: req.file.path,
        googleFormLink: googleFormLink.trim(),
        date: new Date(date),
        createdBy: req.session.adminId,
      });

      await newEvent.save();
      res.redirect("/admin/events");
    } catch (err) {
      console.error("Create event error:", err);
      res.render("admin/event-form", {
        event: null,
        error: "Server error. Please try again.",
      });
    }
  }
);

/**
 * GET /admin/events/:id/edit - Render edit event form (Team Head only)
 */
router.get("/admin/events/:id/edit", isLoggedIn, isTeamHead, async (req, res) => {
  try {
    const { id } = req.params;
    const event = await Event.findById(id);
    
    if (!event) {
      return res.status(404).send("Event not found");
    }

    // Check if event was created by admin in the same team
    const currentAdmin = await Admin.findById(req.session.adminId);
    const eventCreator = await Admin.findById(event.createdBy);
    
    if (eventCreator.team !== currentAdmin.team) {
      return res.status(403).send("You can only edit events from your team");
    }

    res.render("admin/event-form", {
      event,
      error: null,
      isTeamHead: currentAdmin.isHead,
      currentAdmin,
    });
  } catch (err) {
    console.error("Edit event page error:", err);
    res.status(500).send("Server error");
  }
});

/**
 * POST /admin/events/:id/edit - Update event (Team Head only)
 */
router.post(
  "/admin/events/:id/edit",
  isLoggedIn,
  isTeamHead,
  uploadEventImage.single("image"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const { title, description, googleFormLink, date, location, category, status } = req.body;

      const event = await Event.findById(id);
      if (!event) {
        return res.render("admin/event-form", {
          event: null,
          error: "Event not found",
        });
      }

      // Check if event was created by admin in the same team
      const currentAdmin = await Admin.findById(req.session.adminId);
      const eventCreator = await Admin.findById(event.createdBy);
      
      if (eventCreator.team !== currentAdmin.team) {
        return res.status(403).send("You can only edit events from your team");
      }

      // Update fields
      event.title = title.trim();
      event.description = description.trim();
      event.googleFormLink = googleFormLink.trim();
      event.date = new Date(date);
      if (location) event.location = location.trim();
      if (category) event.category = category;
      if (status) event.status = status;

      // Update image if uploaded
      if (req.file) {
        event.imageUrl = req.file.path;
      }

      await event.save();
      res.redirect("/admin/events");
    } catch (err) {
      console.error("Update event error:", err);
      const event = await Event.findById(req.params.id);
      res.render("admin/event-form", {
        event,
        error: "Server error. Please try again.",
      });
    }
  }
);

/**
 * POST /admin/events/:id/delete - Delete event (Team Head only)
 */
router.post("/admin/events/:id/delete", isLoggedIn, isTeamHead, async (req, res) => {
  try {
    const { id } = req.params;
    const event = await Event.findById(id);

    if (!event) {
      return res.status(404).json({ success: false, message: "Event not found" });
    }

    // Check if event was created by admin in the same team
    const currentAdmin = await Admin.findById(req.session.adminId);
    const eventCreator = await Admin.findById(event.createdBy);
    
    if (eventCreator.team !== currentAdmin.team) {
      return res.status(403).json({
        success: false,
        message: "You can only delete events from your team",
      });
    }

    await Event.findByIdAndDelete(id);
    res.json({ success: true, message: "Event deleted successfully" });
  } catch (err) {
    console.error("Delete event error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// ============================================================================
// RESOURCES (Team Head can create, all can view)
// ============================================================================

/**
 * GET /admin/resources - View all resources
 */
router.get("/admin/resources", isLoggedIn, async (req, res) => {
  try {
    const currentAdmin = await Admin.findById(req.session.adminId);
    if (!currentAdmin) {
      req.session.destroy();
      return res.redirect("/admin/signin");
    }

    // Get all resources created by admins in the same team
    const teamAdminIds = await Admin.find({ team: currentAdmin.team }).distinct("_id");
    const resources = await Resource.find({ createdBy: { $in: teamAdminIds } })
      .populate("createdBy", "username email")
      .sort({ createdAt: -1 });

    res.render("admin/resources", {
      resources,
      isTeamHead: currentAdmin.isHead,
      currentAdmin,
    });
  } catch (err) {
    console.error("Resources list error:", err);
    res.status(500).send("Server error");
  }
});

/**
 * GET /admin/resources/new - Render create resource form (Team Head only)
 */
router.get("/admin/resources/new", isLoggedIn, isTeamHead, async (req, res) => {
  try {
    const currentAdmin = await Admin.findById(req.session.adminId);
    res.render("admin/resource-form", { 
      resource: null, 
      error: null,
      isTeamHead: currentAdmin ? currentAdmin.isHead : false,
      currentAdmin: currentAdmin || {},
    });
  } catch (err) {
    res.render("admin/resource-form", { 
      resource: null, 
      error: null,
      isTeamHead: false,
      currentAdmin: {},
    });
  }
});

/**
 * POST /admin/resources - Create new resource (Team Head only)
 */
router.post(
  "/admin/resources",
  isLoggedIn,
  isTeamHead,
  uploadResourceImage.single("image"),
  async (req, res) => {
    try {
      const { title, description, link } = req.body;

      if (!title || !description || !link) {
        return res.render("admin/resource-form", {
          resource: null,
          error: "All fields are required",
        });
      }

      if (!req.file) {
        return res.render("admin/resource-form", {
          resource: null,
          error: "Resource image is required",
        });
      }

      const newResource = new Resource({
        title: title.trim(),
        description: description.trim(),
        imageUrl: req.file.path,
        link: link.trim(),
        createdBy: req.session.adminId,
      });

      await newResource.save();
      res.redirect("/admin/resources");
    } catch (err) {
      console.error("Create resource error:", err);
      res.render("admin/resource-form", {
        resource: null,
        error: "Server error. Please try again.",
      });
    }
  }
);

/**
 * GET /admin/resources/:id/edit - Render edit resource form (Team Head only)
 */
router.get("/admin/resources/:id/edit", isLoggedIn, isTeamHead, async (req, res) => {
  try {
    const { id } = req.params;
    const resource = await Resource.findById(id);
    
    if (!resource) {
      return res.status(404).send("Resource not found");
    }

    // Check if resource was created by admin in the same team
    const currentAdmin = await Admin.findById(req.session.adminId);
    const resourceCreator = await Admin.findById(resource.createdBy);
    
    if (resourceCreator.team !== currentAdmin.team) {
      return res.status(403).send("You can only edit resources from your team");
    }

    res.render("admin/resource-form", {
      resource,
      error: null,
      isTeamHead: currentAdmin.isHead,
      currentAdmin,
    });
  } catch (err) {
    console.error("Edit resource page error:", err);
    res.status(500).send("Server error");
  }
});

/**
 * POST /admin/resources/:id/edit - Update resource (Team Head only)
 */
router.post(
  "/admin/resources/:id/edit",
  isLoggedIn,
  isTeamHead,
  uploadResourceImage.single("image"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const { title, description, link } = req.body;

      const resource = await Resource.findById(id);
      if (!resource) {
        return res.render("admin/resource-form", {
          resource: null,
          error: "Resource not found",
        });
      }

      // Check if resource was created by admin in the same team
      const currentAdmin = await Admin.findById(req.session.adminId);
      const resourceCreator = await Admin.findById(resource.createdBy);
      
      if (resourceCreator.team !== currentAdmin.team) {
        return res.status(403).send("You can only edit resources from your team");
      }

      // Update fields
      resource.title = title.trim();
      resource.description = description.trim();
      resource.link = link.trim();

      // Update image if uploaded
      if (req.file) {
        resource.imageUrl = req.file.path;
      }

      await resource.save();
      res.redirect("/admin/resources");
    } catch (err) {
      console.error("Update resource error:", err);
      const resource = await Resource.findById(req.params.id);
      res.render("admin/resource-form", {
        resource,
        error: "Server error. Please try again.",
      });
    }
  }
);

/**
 * POST /admin/resources/:id/delete - Delete resource (Team Head only)
 */
router.post("/admin/resources/:id/delete", isLoggedIn, isTeamHead, async (req, res) => {
  try {
    const { id } = req.params;
    const resource = await Resource.findById(id);

    if (!resource) {
      return res.status(404).json({ success: false, message: "Resource not found" });
    }

    // Check if resource was created by admin in the same team
    const currentAdmin = await Admin.findById(req.session.adminId);
    const resourceCreator = await Admin.findById(resource.createdBy);
    
    if (resourceCreator.team !== currentAdmin.team) {
      return res.status(403).json({
        success: false,
        message: "You can only delete resources from your team",
      });
    }

    await Resource.findByIdAndDelete(id);
    res.json({ success: true, message: "Resource deleted successfully" });
  } catch (err) {
    console.error("Delete resource error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// ============================================================================
// VIEW SITE
// ============================================================================

/**
 * GET /admin/view-site - Redirect to home page
 */
router.get("/admin/view-site", isLoggedIn, (req, res) => {
  res.redirect("/");
});

// ============================================================================
// USER MANAGEMENT (View and Delete Regular Users)
// ============================================================================

/**
 * GET /admin/user-management - View all regular users
 */
router.get("/admin/user-management", isLoggedIn, async (req, res) => {
  try {
    const currentAdmin = await Admin.findById(req.session.adminId);
    if (!currentAdmin) {
      req.session.destroy();
      return res.redirect("/admin/signin");
    }

    const users = await User.find()
      .select("-passwordHash")
      .sort({ createdAt: -1 });

    res.render("admin/user-management", {
      users,
      currentAdmin,
      isTeamHead: currentAdmin.isHead,
    });
  } catch (err) {
    console.error("User management error:", err);
    res.status(500).send("Server error");
  }
});

/**
 * POST /admin/user-management/:id/delete - Delete user (Team Head only)
 */
router.post("/admin/user-management/:id/delete", isLoggedIn, isTeamHead, async (req, res) => {
  try {
    const { id } = req.params;
    const user = await User.findById(id);

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    await User.findByIdAndDelete(id);
    res.json({ success: true, message: "User deleted successfully" });
  } catch (err) {
    console.error("Delete user error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;
