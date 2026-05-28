# Eco-Cart ML Service (FastAPI)

Hybrid recommendation microservice for **Eco-Cart – AI-powered eco-aware ecommerce recommendation system**.

## What this service provides

- **Personalized recommendations** (hybrid):
  - Content-Based Filtering: **TF-IDF + cosine similarity**
  - Collaborative Filtering: implicit **user-item interaction matrix + cosine similarity**
  - Eco-score weighted ranking
- **Similar products** API (content similarity)
- **Trending/fallback** recommendations API

### Final scoring formula (required)

\[
FinalScore = 0.4 \cdot collaborative\_score + 0.4 \cdot content\_score + 0.2 \cdot eco\_score
\]

## API Endpoints

- `GET /health`
- `POST /recommendations/personalized`
- `POST /recommendations/similar`
- `POST /recommendations/trending`
- `POST /recommend` (backward-compatible alias for Node backend; forwards to `/recommendations/personalized`)

## Run locally

From `ml-service/`:

```bash
# Use Python 3.11 or 3.12 (64-bit). Python 3.14 x86 can fail to build numpy/scipy wheels.
python -m venv .venv
. .venv/Scripts/activate  # Windows PowerShell: .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

## Request examples

### 1) Personalized recommendations

```json
{
  "topN": 12,
  "catalog": [
    {
      "productId": "1",
      "title": "Organic Cotton T-Shirt",
      "category": "Apparel",
      "description": "GOTS certified organic cotton.",
      "tags": ["organic", "fair-trade", "cotton"],
      "price": 29.99,
      "ecoScore": 88,
      "ratings": 4.5
    }
  ],
  "user": {
    "userId": "u1",
    "history": [],
    "sessionActivity": [
      { "userId": "u1", "productId": "1", "event": "view", "purchased": false }
    ]
  },
  "interactions": [
    { "userId": "u2", "productId": "1", "event": "purchase", "purchased": true }
  ]
}
```

### 2) Similar products

```json
{ "productId": "1", "topN": 10, "catalog": [ /* same product schema */ ] }
```

### 3) Trending (fallback)

```json
{ "topN": 12, "catalog": [ /* same product schema */ ] }
```

## Notes on the ML methods (required explanations)

- **Cosine similarity**: measures the angle between two vectors. It’s great for TF‑IDF because we care about *direction* (shared terms/features), not raw magnitude.
- **TF‑IDF**: transforms product text/features into a sparse vector where common words are downweighted and discriminative words get higher weight.
- **Collaborative filtering**: learns from implicit feedback (views, cart adds, purchases, ratings) by building a **user-item matrix** and using cosine similarity to infer “users who liked X also interacted with Y”.
- **Hybrid scoring**: combines collaborative + content + eco normalized score using the formula above. This makes recommendations both relevant and sustainability-aware.

## Node.js backend integration

Your backend already supports the ML service with `fetchHybridRecommendations()`:

- Set environment variables:
  - `USE_ML_SERVICE=true`
  - `ML_SERVICE_URL=http://127.0.0.1:8000`

Then call:
- `GET /api/recommendations` (your existing backend route), which forwards to `POST /recommend` on this service when enabled.

## Sample MongoDB schemas (Mongoose-style)

### Product

- `title`, `category`, `description`, `tags`, `price`, `ecoScore`, `ratings` are required by the ML module.

```js
const ProductSchema = new mongoose.Schema({
  title: { type: String, required: true },
  category: { type: String, index: true },
  description: { type: String, default: "" },
  tags: { type: [String], default: [] },
  price: { type: Number, required: true },
  ecoScore: { type: Number, default: 0 },
  ratings: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });
```

### User interaction signals

```js
const InteractionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", index: true },
  event: { type: String, enum: ["view","search","cart_add","purchase","rating"], required: true },
  rating: { type: Number, min: 0, max: 5 },
  purchased: { type: Boolean, default: false }
}, { timestamps: true });
```

