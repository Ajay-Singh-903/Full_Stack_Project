# Eco Shop: Eco Rewards + Real-Time Recommendations

This project now includes:

- Eco point earning on cart/order flow (`floor(ecoScore / 10)` per item)
- Eco point redemption at checkout (`100 points = $1`)
- Persistent per-user counters:
  - `ecoPoints`
  - `totalEarnedPoints`
  - `totalRedeemedPoints`
- Real-time recommendation refresh signals on:
  - product views
  - add-to-cart
  - purchase/checkout
- Hybrid recommendation backend:
  - content-based + collaborative + eco-weighted ranking
  - TF-IDF + cosine similarity

## Updated models

- `backend/src/models/User.model.js`
  - `ecoPoints`, `totalEarnedPoints`, `totalRedeemedPoints`, `cartEcoPoints`
- `backend/src/models/Order.model.js`
  - `products`, `lines`, `subtotal`, `finalAmount`, `ecoPointsUsed`, `discountApplied`
  - backward-compatible fields kept: `total`, `ecoPointsRedeemed`, `discountFromEcoPoints`
- `backend/src/models/Cart.model.js`
  - `items`, `subtotal`, `ecoPointsPreview`
- `backend/src/models/Interaction.model.js`
  - `userId`, `productId`, `event`, `rating`, `metadata`

## API endpoints

- Cart
  - `GET /api/cart`
  - `POST /api/cart` (add/update single item)
  - `PUT /api/cart` (replace full cart)
  - `DELETE /api/cart/:productId`
  - `DELETE /api/cart`
- Orders
  - `POST /api/orders`
  - `POST /api/orders/:id/confirm-payment`
  - `POST /api/orders/:id/confirm-stripe`
- Interactions
  - `POST /api/interactions`
- Recommendations
  - `GET /api/recommendations`
  - `GET /api/recommendations/:userId`
  - Compatibility aliases also mounted at `/recommendations` and `/interactions`

## ML service endpoints

- `POST /recommend` (existing compatibility endpoint)
- `POST /recommendations/personalized`
- `POST /recommendations/trending`
- `POST /recommendations/similar`

## Environment variables

### Backend (`backend/.env`)

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/eco_recommender
JWT_SECRET=change-me-in-production
SESSION_SECRET=change-session-secret
NODE_ENV=development
ML_SERVICE_URL=http://127.0.0.1:8000
USE_ML_SERVICE=true
FRONTEND_URL=http://localhost:5174
```

### Frontend (`frontend/.env`)

```env
VITE_API_URL=http://localhost:5000
```

## Install dependencies

```bash
# backend
cd backend
npm install

# frontend
cd ../frontend
npm install

# ml-service
cd ../ml-service
python -m pip install -r requirements.txt
```

## Run all services

```bash
# terminal 1 - ML
cd ml-service
python -m uvicorn app.main:app --reload --port 8000

# terminal 2 - backend
cd backend
npm run dev

# terminal 3 - frontend
cd frontend
npm run dev
```

## Real-time flow summary

Frontend emits events:

- `eco:interaction`
- `eco:cart-updated`

`Recommendations` page listens to those events and re-fetches automatically without a full page reload.
