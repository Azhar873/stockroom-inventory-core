
import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

// Middleware
app.use(
  cors({
    origin: "http://localhost:5173",
  })
);

app.use(express.json());

// Health check API
app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "StockRoom API is running",
    version: "1.0.0",
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`StockRoom API running at http://localhost:${PORT}`);
});
