import cloudinary from "../config/cloudinary.js";

export const uploadBuffer = (buffer, folder = "ecocollect") =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({ folder }, (err, result) =>
      err ? reject(err) : resolve(result)
    );
    stream.end(buffer);
  });