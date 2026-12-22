import multer from "multer";

const allowed = ["image/jpeg", "image/png", "image/webp"];

export default multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter: (req, file, cb) => {
    if (allowed.includes(file.mimetype)) return cb(null, true);
    const err = new Error("Only JPG, PNG or WEBP images are allowed");
    err.status = 400;
    cb(err);
  },
});