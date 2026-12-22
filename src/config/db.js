import mongoose from "mongoose";

let promise;

export const connectDB = () => {
  if (!promise) {
    promise = mongoose
      .connect(process.env.MONGODB_URI, { dbName: process.env.DB_NAME })
      .then(() => console.log("MongoDB connected"))
      .catch((e) => {
        promise = null;
        throw e;
      });
  }
  return promise;
};