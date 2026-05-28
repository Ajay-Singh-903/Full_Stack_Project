import mongoose from "mongoose";

const interactionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true, index: true },
    event: {
      type: String,
      required: true,
      enum: ["click", "view", "cart_add", "purchase", "rating", "search"],
      index: true,
    },
    rating: { type: Number, min: 0, max: 5, default: null },
    metadata: { type: Map, of: String, default: {} },
    at: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

interactionSchema.index({ userId: 1, at: -1 });

export const Interaction = mongoose.model("Interaction", interactionSchema);

