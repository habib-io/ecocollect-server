import { createRemoteJWKSet, jwtVerify } from "jose";

const JWKS = createRemoteJWKSet(
  new URL(`${process.env.CLIENT_URL}/api/auth/jwks`)
);

export const verifyJWT = async (req, res, next) => {
  try {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) {
      return res.status(401).json({ message: "No token" });
    }
    const token = header.split(" ")[1];
    const { payload } = await jwtVerify(token, JWKS);
    if (payload.isActive === false) {
      return res.status(403).json({ message: "Account deactivated" });
    }
    req.user = payload; // { id, email, name, role, isActive }
    next();
  } catch (e) {
    console.error("JWT error:", e.message);
    res.status(401).json({ message: "Invalid or expired token" });
  }
};

export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user?.role)
    ? next()
    : res.status(403).json({ message: "Forbidden" });