import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

// Load environment variables
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Middleware
  app.use(express.json({ limit: "10mb" }));

  // Initialize Gemini API (lazy & safe check)
  const getGeminiClient = () => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "undefined" || apiKey.trim() === "" || apiKey.includes("YOUR_API_KEY")) {
      console.warn("⚠️ Warning: GEMINI_API_KEY is not defined or is a placeholder. AI handwriting recognition will fallback to simulated engine.");
      return null;
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  };

  const ai = getGeminiClient();

  // API Route for AI Handwriting recognition
  app.post("/api/gemini/recognize", async (req, res) => {
    try {
      const { image, expectedType, context } = req.body;

      if (!image) {
        return res.status(400).json({ error: "Missing image data" });
      }

      // If Gemini client is not initialized, fallback to simulated recognition
      if (!ai) {
        // Fallback simulated response: let client know we are in offline fallback mode
        return res.json({
          text: "FALLBACK_DETECT",
          simulated: true,
          message: "Gemini API Key is missing. Using offline handwriting math engine.",
        });
      }

      // Prepare image part for Gemini
      // Expecting image to be data URL: data:image/png;base64,iVBORw0K...
      const base64Data = image.replace(/^data:image\/\w+;base64,/, "");
      const mimeType = image.match(/^data:(image\/\w+);base64,/)?.[1] || "image/png";

      const imagePart = {
        inlineData: {
          mimeType,
          data: base64Data,
        },
      };

      const prompt = `This is a handwriting canvas from a children math RPG game.
Analyze the handwritten character(s) in this image.
The handwritten text is a single number, a simple math expression, or a couple of numbers.
Context of the current question: "${context || 'General arithmetic math question'}"
Expected answer pattern: "${expectedType || 'integer'}"

Return ONLY the recognized plain-text string (e.g. "5", "13", "-2", "x+2", "3,2").
Do NOT include any markdown formatting, no backticks, no spaces, no explanation, no bold text.
Just the raw plain text. If there is nothing drawn or it is completely blank, return "EMPTY".`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: { parts: [imagePart, { text: prompt }] },
        config: {
          temperature: 0.1,
        },
      });

      const recognizedText = response.text ? response.text.trim() : "EMPTY";
      console.log(`[AI Recognition] Recognized: "${recognizedText}" for context: "${context}"`);

      res.json({ text: recognizedText, simulated: false });
    } catch (error: any) {
      const isQuotaError = error?.message?.includes("quota") || error?.status === "RESOURCE_EXHAUSTED" || String(error).includes("429") || String(error.message).includes("limit");
      if (isQuotaError) {
        console.warn("⚠️ [Gemini API] Quota exceeded (429 / RESOURCE_EXHAUSTED). Gracefully falling back to local math engine.");
      } else {
        console.warn("⚠️ [Gemini API] Error occurred:", error.message || error);
      }
      // Instead of failing with 500 error, gracefully fallback to local math engine to prevent breaking the game
      res.json({
        text: "FALLBACK_DETECT",
        simulated: true,
        message: `Gemini API call inactive. Switched to offline handwriting math engine.`,
      });
    }
  });

  // API for status/health check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", aiEnabled: !!process.env.GEMINI_API_KEY });
  });

  // Vite integration
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
