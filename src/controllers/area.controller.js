import { z } from "zod";
import Area from "../models/Area.js";
import Request from "../models/Request.js";
import { makeCrud } from "./crudFactory.js";

const schema = z.object({
  name: z.string().trim().min(2, "Area name is required"),
  city: z.string().trim().min(2, "City / district is required"),
  description: z.string().trim().optional().default(""),
  isActive: z.boolean().default(true),
});

export default makeCrud({
  Model: Area,
  schema,
  searchFields: ["name", "city"],
  usedCheck: (id) => Request.exists({ "pickup.area": id }),
  label: "Area",
});