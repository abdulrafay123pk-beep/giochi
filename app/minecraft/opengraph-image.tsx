import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "Minecraft 3D";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          background: "linear-gradient(135deg, #1e3a8a 0%, #7c3aed 100%)",
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            fontSize: 120,
            fontWeight: "bold",
            color: "white",
            textShadow: "4px 4px 8px rgba(0,0,0,0.5)",
          }}
        >
          🧱 Minecraft 3D
        </div>
        <div
          style={{
            fontSize: 40,
            color: "rgba(255,255,255,0.9)",
            marginTop: 20,
          }}
        >
          Costruisci, esplora e sopravvivi
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
