const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const multer = require('multer');

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Storage configuration for admin photos
const adminPhotoStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: 'codevimarsh/admins',
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
    transformation: [{ width: 500, height: 500, crop: 'limit' }],
  },
});

// Storage configuration for events
const eventImageStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: 'codevimarsh/events',
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
    transformation: [{ width: 1200, height: 800, crop: 'limit' }],
  },
});

// Storage configuration for resources
const resourceImageStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: 'codevimarsh/resources',
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
    transformation: [{ width: 1200, height: 800, crop: 'limit' }],
  },
});

// Multer upload instances
const uploadAdminPhoto = multer({ storage: adminPhotoStorage });
const uploadEventImage = multer({ storage: eventImageStorage });
const uploadResourceImage = multer({ storage: resourceImageStorage });

module.exports = {
  cloudinary,
  uploadAdminPhoto,
  uploadEventImage,
  uploadResourceImage,
};

