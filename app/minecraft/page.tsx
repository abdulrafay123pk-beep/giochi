import Scena3D from "../Scena3D";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Minecraft 3D - Gioca Online Gratis",
  description: "Costruisci, esplora e sopravvivi in un mondo fatto di blocchi. Gioca a Minecraft 3D gratis nel browser!",
};

export default function MinecraftPage() {
  return (
    <div className="relative w-full h-screen">
      {/* Pulsante torna indietro (sopra il gioco) */}
      <Link
        href="/"
        className="absolute top-4 left-4 z-50 bg-black/70 hover:bg-black/90 text-white px-4 py-2 rounded-lg backdrop-blur-sm border border-white/20 transition-all flex items-center gap-2 group"
      >
        <svg className="w-5 h-5 group-hover:-translate-x-1 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
        </svg>
        Tutti i giochi
      </Link>

      {/* Gioco a schermo intero */}
      <Scena3D />
    </div>
  );
}
