"use client";

import Link from "next/link";
import Image from "next/image";
import { useState } from "react";

const giochi = [
  {
    id: "minecraft",
    titolo: "Minecraft 3D",
    descrizione: "Costruisci, esplora e sopravvivi in un mondo fatto di blocchi",
    immagine: "/minecraft-thumb.svg",
    url: "/minecraft",
    colore: "from-blue-600 to-purple-600",
    icona: "🧱",
  },
  {
    id: "coming-soon-1",
    titolo: "Prossimamente",
    descrizione: "Nuovo gioco in arrivo",
    immagine: "/placeholder.svg",
    url: "#",
    comingSoon: true,
    colore: "from-gray-600 to-gray-800",
    icona: "🎮",
  },
  {
    id: "coming-soon-2",
    titolo: "Prossimamente",
    descrizione: "Nuovo gioco in arrivo",
    immagine: "/placeholder.svg",
    url: "#",
    comingSoon: true,
    colore: "from-gray-600 to-gray-800",
    icona: "🕹️",
  },
  {
    id: "coming-soon-3",
    titolo: "Prossimamente",
    descrizione: "Nuovo gioco in arrivo",
    immagine: "/placeholder.svg",
    url: "#",
    comingSoon: true,
    colore: "from-gray-600 to-gray-800",
    icona: "👾",
  },
];

export default function Home() {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  return (
    <main className="min-h-screen bg-[#0a0a0f] relative overflow-hidden">
      {/* Sfondo animato con gradient scuro */}
      <div className="fixed inset-0 bg-gradient-to-br from-[#0f0f1e] via-[#1a1a2e] to-[#16213e] opacity-95" />
      <div className="fixed inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(79,70,229,0.15),rgba(0,0,0,0))]" />
      
      {/* Particelle animate */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        {[...Array(20)].map((_, i) => (
          <div
            key={i}
            className="absolute w-1.5 h-1.5 bg-indigo-500/30 rounded-full animate-float"
            style={{
              left: `${Math.random() * 100}%`,
              top: `${Math.random() * 100}%`,
              animationDelay: `${Math.random() * 5}s`,
              animationDuration: `${10 + Math.random() * 10}s`,
            }}
          />
        ))}
      </div>

      <div className="relative z-10">
        {/* Header moderno scuro */}
        <header className="backdrop-blur-2xl bg-black/60 border-b border-white/5 sticky top-0 z-50 shadow-2xl shadow-black/50">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                {/* Logo personalizzato Abdul Game */}
                <div className="relative group">
                  <div className="absolute inset-0 bg-gradient-to-r from-indigo-600 to-purple-600 rounded-2xl blur opacity-75 group-hover:opacity-100 transition duration-300"></div>
                  <div className="relative w-14 h-14 bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 rounded-2xl flex items-center justify-center shadow-xl">
                    <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                </div>
                <div>
                  <h1 className="text-3xl sm:text-4xl font-black bg-clip-text text-transparent bg-gradient-to-r from-indigo-400 via-purple-400 to-pink-400 tracking-tight">
                    Abdul Game
                  </h1>
                  <p className="text-gray-500 text-sm mt-1 font-medium">Premium Gaming Experience</p>
                </div>
              </div>
              <div className="hidden sm:flex items-center gap-3">
                <div className="px-4 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-sm font-bold flex items-center gap-2 shadow-lg shadow-emerald-500/10">
                  <div className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse shadow-lg shadow-emerald-500" />
                  Online
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Hero section */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <div className="text-center mb-16">
            <h2 className="text-6xl sm:text-7xl font-black text-white mb-6 animate-fade-in tracking-tight">
              I Tuoi Giochi
              <span className="block bg-clip-text text-transparent bg-gradient-to-r from-indigo-400 to-purple-400">
                Preferiti
              </span>
            </h2>
            <p className="text-xl text-gray-400 max-w-2xl mx-auto animate-fade-in-delay font-light">
              Gioca ai migliori giochi HTML5 direttamente nel browser.<br />
              <span className="text-indigo-400 font-semibold">Nessun download.</span> Solo puro divertimento.
            </p>
          </div>

          {/* Griglia giochi con tema scuro */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
            {giochi.map((gioco, index) => (
              <Link
                key={gioco.id}
                href={gioco.url}
                className={`group relative block ${gioco.comingSoon ? "cursor-not-allowed" : ""}`}
                onClick={(e) => gioco.comingSoon && e.preventDefault()}
                onMouseEnter={() => setHoveredId(gioco.id)}
                onMouseLeave={() => setHoveredId(null)}
                style={{
                  animationDelay: `${index * 0.1}s`,
                }}
              >
                <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-white/5 to-white/[0.02] backdrop-blur-2xl border border-white/10 transition-all duration-500 hover:scale-[1.02] hover:border-indigo-500/50 hover:shadow-2xl hover:shadow-indigo-500/20 animate-slide-up">
                  {/* Badge categoria */}
                  {!gioco.comingSoon && (
                    <div className="absolute top-4 right-4 z-10 px-3 py-1.5 rounded-xl bg-indigo-500/90 backdrop-blur-sm text-white text-xs font-bold uppercase shadow-lg shadow-indigo-500/50">
                      Gioca ora
                    </div>
                  )}

                  {/* Immagine con overlay scuro */}
                  <div className="relative h-56 overflow-hidden bg-black/40">
                    <div className={`absolute inset-0 bg-gradient-to-br ${gioco.colore} opacity-60`} />
                    
                    {gioco.immagine !== "/placeholder.svg" ? (
                      <Image
                        src={gioco.immagine}
                        alt={gioco.titolo}
                        fill
                        className="object-cover mix-blend-overlay transition-transform duration-700 group-hover:scale-110"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <span className="text-8xl opacity-40 group-hover:scale-125 transition-transform duration-500 filter grayscale group-hover:grayscale-0">
                          {gioco.icona}
                        </span>
                      </div>
                    )}

                    {/* Overlay prossimamente */}
                    {gioco.comingSoon && (
                      <div className="absolute inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center">
                        <div className="text-center">
                          <div className="text-6xl mb-3 animate-bounce filter grayscale">{gioco.icona}</div>
                          <span className="text-gray-400 text-lg font-bold">Prossimamente</span>
                        </div>
                      </div>
                    )}

                    {/* Effetto glow scuro on hover */}
                    {hoveredId === gioco.id && !gioco.comingSoon && (
                      <div className="absolute inset-0 bg-gradient-to-t from-indigo-600/40 to-transparent" />
                    )}
                  </div>

                  {/* Contenuto card */}
                  <div className="p-6 relative bg-gradient-to-b from-transparent to-black/20">
                    <h3 className="text-2xl font-bold text-white mb-2 group-hover:text-indigo-300 transition-colors duration-300">
                      {gioco.titolo}
                    </h3>
                    <p className="text-gray-500 text-sm mb-4 line-clamp-2">{gioco.descrizione}</p>
                    
                    {!gioco.comingSoon && (
                      <div className="flex items-center justify-between">
                        <div className="flex items-center text-indigo-400 font-bold group-hover:text-indigo-300 transition-colors">
                          <span>Gioca</span>
                          <svg
                            className="w-5 h-5 ml-2 group-hover:translate-x-2 transition-transform duration-300"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                          </svg>
                        </div>
                        <div className="flex gap-1">
                          {[...Array(5)].map((_, i) => (
                            <svg key={i} className="w-4 h-4 text-yellow-500" fill="currentColor" viewBox="0 0 20 20">
                              <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                            </svg>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Bordo luminoso scuro on hover */}
                  {hoveredId === gioco.id && !gioco.comingSoon && (
                    <div className="absolute inset-0 rounded-3xl border-2 border-indigo-500/50 pointer-events-none" />
                  )}
                </div>
              </Link>
            ))}
          </div>
        </div>

        {/* Footer scuro moderno */}
        <footer className="backdrop-blur-2xl bg-black/60 border-t border-white/5 mt-24 shadow-2xl shadow-black/50">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
            <div className="text-center">
              <div className="flex items-center justify-center gap-3 mb-4">
                <div className="w-10 h-10 bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 rounded-xl flex items-center justify-center shadow-lg">
                  <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <span className="text-2xl font-black text-white">Abdul Game</span>
              </div>
              <p className="text-gray-500 mb-6 font-light">Premium gaming experience • Gioca gratis</p>
              <div className="flex items-center justify-center gap-6 text-sm text-gray-600">
                <span>© 2025 Abdul Game</span>
                <span className="w-1 h-1 bg-gray-600 rounded-full" />
                <span>Made with ❤️</span>
              </div>
            </div>
          </div>
        </footer>
      </div>

      <style jsx global>{`
        @keyframes float {
          0%, 100% { transform: translateY(0) translateX(0); }
          50% { transform: translateY(-20px) translateX(10px); }
        }
        @keyframes gradient {
          0%, 100% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
        }
        @keyframes fade-in {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes slide-up {
          from { opacity: 0; transform: translateY(30px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes pulse-slow {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
        .animate-float { animation: float ease-in-out infinite; }
        .animate-gradient { 
          background-size: 200% 200%;
          animation: gradient 3s ease infinite;
        }
        .animate-fade-in { animation: fade-in 0.8s ease-out forwards; }
        .animate-fade-in-delay { animation: fade-in 0.8s ease-out 0.2s forwards; opacity: 0; }
        .animate-slide-up { animation: slide-up 0.6s ease-out forwards; }
        .animate-pulse-slow { animation: pulse-slow 3s ease-in-out infinite; }
      `}</style>
    </main>
  );
}
