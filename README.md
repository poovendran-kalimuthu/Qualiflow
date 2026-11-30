# Qualiflow — Quality Management System (MERN Starter)

Clean MERN foundation (**MongoDB**, **Express**, **React JS**, **Node.js**) configured with **DM Sans**, **Google OAuth + Email/Password** login, **RBAC**, and **User Management**.

## Project Structure

- `backend/` — Express + Mongoose API (`http://localhost:5000`)
  - Auth (`/api/auth/config`, `/api/auth/login`, `/api/auth/google`, `/api/auth/password`, `/api/auth/me`)
  - User Management (`/api/users`) protected by `Administration` RBAC
- `frontend-react/` — React 19 + Vite JS workspace (`http://localhost:5173`)

## Quick Start

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment** in `.env`:
   Set `MONGO_URI`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `JWT_SECRET`.

3. **Initialize Administration account**:
   ```bash
   npm run seed
   ```

4. **Start the app**:
   Double-click `Start.bat` or run:
   ```bash
   npm run dev
   ```
