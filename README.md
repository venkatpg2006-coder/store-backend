# Store Backend – Step 1

## Setup
1. Create a free database at https://supabase.com (or neon.tech). Copy the Postgres connection string.
2. Create a free account at https://cloudinary.com. Copy cloud name, API key, API secret from the dashboard.
3. `cp .env.example .env` and fill in the values.
4. Open the Supabase/Neon SQL editor, paste `schema.sql`, run it.
5. `npm install`
6. `npm run dev` -> http://localhost:5000

## Make yourself admin
Register through POST /auth/register, then run in the SQL editor:
    UPDATE users SET role='admin' WHERE email='you@example.com';
Then log in again to get an admin token.

## Test (curl)
    curl -X POST localhost:5000/auth/login -H "Content-Type: application/json" \
      -d '{"email":"you@example.com","password":"yourpass"}'

    curl -X POST localhost:5000/products -H "Authorization: Bearer TOKEN" \
      -F name="Black Hoodie" -F price=1299 -F sizes="S,M,L,XL" -F stock=20 \
      -F category=hoodies -F image=@/path/to/photo.jpg

    curl localhost:5000/products

## Deploy (Render free)
New Web Service -> connect GitHub repo -> Build: `npm install` -> Start: `npm start`
Add the same env vars in Render. Set CLIENT_URL to your Vercel URL later.
