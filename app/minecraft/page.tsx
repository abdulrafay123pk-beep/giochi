import Scena3D from "../Scena3D";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Minecraft 3D - Abdul Game",
  description: "Costruisci, esplora e sopravvivi in un mondo fatto di blocchi. Gioca a Minecraft 3D gratis nel browser su Abdul Game!",
};

export default function MinecraftPage() {
  return (
    <div className="relative w-full h-screen bg-[#0a0a0f]">
      {/* Pulsante torna indietro con tema scuro */}
      <Link
        href="/"
        className="absolute top-6 left-6 z-50 group flex items-center gap-3 px-5 py-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold rounded-2xl backdrop-blur-xl border border-white/10 shadow-2xl shadow-indigo-500/30 transition-all duration-300 hover:scale-105"
      >
        <svg className="w-5 h-5 group-hover:-translate-x-1 transition-transform duration-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
        </svg>
        <span>Abdul Game</span>
      </Link>

      {/* Badge info gioco scuro */}
      <div className="absolute top-6 right-6 z-50 px-4 py-2 bg-black/80 backdrop-blur-2xl border border-white/10 rounded-2xl text-white font-bold shadow-2xl flex items-center gap-2">
        <div className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse shadow-lg shadow-emerald-500" />
        <span>Minecraft 3D</span>
      </div>

      {/* Gioco a schermo intero */}
      <Scena3D />
    </div>
  );
}
