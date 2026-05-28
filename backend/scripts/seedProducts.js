import "dotenv/config";
import mongoose from "mongoose";
import { Product } from "../src/models/Product.model.js";
import { DEMO_PRODUCTS } from "../src/data/demoProducts.js";

async function run() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is required");
  }
  await mongoose.connect(process.env.MONGODB_URI);

  const names = DEMO_PRODUCTS.map((p) => p.name);
  const existing = await Product.find({ name: { $in: names } }).select({ name: 1 }).lean();
  const existingNames = new Set(existing.map((p) => p.name));

  const toInsert = DEMO_PRODUCTS.filter((p) => !existingNames.has(p.name));
  if (toInsert.length > 0) {
    await Product.insertMany(toInsert);
  }

  const total = await Product.countDocuments();
  console.log(`Seed complete. Inserted: ${toInsert.length}, Total products: ${total}`);
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error("Seed failed:", err.message);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore
  }
  process.exit(1);
});

