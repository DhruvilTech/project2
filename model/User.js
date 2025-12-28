const mongoose = require('mongoose');


const userSchema = new mongoose.Schema(
  {
    pnr: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      match: [/^\d{10}$/, 'PNR must be exactly 10 digits'],
    },
    username: {
      type: String,
      required: true,
     
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email address'],
    },
    year: {
      type: Number,
      required: true,
      min: [1, 'Year must be between 1 and 4'],
      max: [4, 'Year must be between 1 and 4'],
    },

    passwordHash: {
      type: String,
      required: true,    // When you add real auth, hash the password with bcrypt before saving
    },
   
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('User', userSchema);


