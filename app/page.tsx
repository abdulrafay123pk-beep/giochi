"use client";

import Link from "next/link";
import Image from "next/image";

const giochi = [
  {
    id: "minecraft",
    titolo: "Minecraft 3D",
    descrizione: "Costruisci, esplora e sopravvivi in un mondo fatto di blocchi",
    immagine: "/minecraft-thumb.svg",
    url: "/minecraft",
  },
  {
    id: "coming-soon-1",
    titolo: "Prossimamente",
    descrizione: "Nuovo gioco in arrivo",
    immagine: "/placeholder.svg",
    url: "#",
    comingSoon: true,
  },
  {
    id: "coming-soon-2",
    titolo: "Prossimamente",
    descrizione: "Nuovo gioco in arrivo",
    immagine: "/placeholder.svg",
    url: "#",
    comingSoon: true,
  },
  {
    id: "coming-soon-3",
    titolo: "Prossimamente",
    descrizione: "Nuovo gioco in arrivo",
    immagine: "/placeholder.svg",
    url: "#",
    comingSoon: true,
  },
];

export default function Home() {
  return (
    <main className="min-h-screen bg-gradient-to-br from-purple-900 via-blue-900 to-indigo-900">
      {/* Header */}
      <header className="bg-black/30 backdrop-blur-sm border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <h1 className="text-4xl font-bold text-white">🎮 Giochi Online</h1>
          <p className="text-gray-300 mt-2">Gioca gratis ai migliori giochi HTML5</p>
        </div>
      </header>

      {/* Griglia giochi */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {giochi.map((gioco) => (
            <Link
              key={gioco.id}
              href={gioco.url}
              className={`group relative bg-white/10 backdrop-blur-md rounded-2xl overflow-hidden border border-white/20 transition-all duration-300 hover:scale-105 hover:bg-white/20 hover:shadow-2xl hover:shadow-purple-500/50 ${
                gioco.comingSoon ? "cursor-not-allowed opacity-60" : ""
              }`}
              onClick={(e) => gioco.comingSoon && e.preventDefault()}
            >
              {/* Immagine */}
              <div className="relative h-48 bg-gradient-to-br from-blue-600 to-purple-600 overflow-hidden">
                {gioco.immagine !== "/placeholder.jpg" ? (
                  <Image
                    src={gioco.immagine}
                    alt={gioco.titolo}
                    fill
                    className="object-cover"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white/50 text-6xl">
                    {gioco.comingSoon ? "🎮" : "🕹️"}
                  </div>
                )}
                {gioco.comingSoon && (
                  <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                    <span className="text-white text-xl font-bold">Prossimamente</span>
                  </div>
                )}
              </div>

              {/* Contenuto */}
              <div className="p-5">
                <h3 className="text-xl font-bold text-white mb-2 group-hover:text-yellow-300 transition-colors">
                  {gioco.titolo}
                </h3>
                <p className="text-gray-300 text-sm line-clamp-2">{gioco.descrizione}</p>
                {!gioco.comingSoon && (
                  <div className="mt-4 flex items-center text-yellow-300 text-sm font-semibold">
                    Gioca ora
                    <svg className="w-4 h-4 ml-1 group-hover:translate-x-1 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </div>
                )}
              </div>
            </Link>
          ))}
        </div>
      </div>

      {/* Footer */}
      <footer className="bg-black/30 backdrop-blur-sm border-t border-white/10 mt-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 text-center text-gray-400">
          <p>© 2025 Giochi Online. Tutti i giochi sono gratuiti.</p>
        </div>
      </footer>
    </main>
  );
}
