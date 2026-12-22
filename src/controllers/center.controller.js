import { z } from "zod";
import RecyclingCenter from "../models/RecyclingCenter.js";
import Request from "../models/Request.js";
import { makeCrud } from "./crudFactory.js";

const schema = z.object({
  name: z.string().trim().min(2, "Center name is required"),
  location: z.string().trim().optional().default(""),
  isActive: z.boolean().default(true),
});

export default makeCrud({
  Model: RecyclingCenter,
  schema,
  searchFields: ["name", "location"],
  usedCheck: (id) => Request.exists({ "items.recyclingCenter": id }),
  label: "Recycling center",
});