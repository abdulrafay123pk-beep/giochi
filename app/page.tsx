"use client";

import Link from "next/link";
import Image from "next/image";
import { useState } from "react";

const giochi = [
  {
    id: "abdulcraft",
    titolo: "AbdulCraft",
    descrizione: "Costruisci, esplora e sopravvivi in un mondo fatto di blocchi",
    categoria: "Avventura • Survival",
    immagine: "/abdulcraft-thumb.svg",
    url: "/abdulcraft",
    featured: true,
  },
  {
    id: "coming-soon-1",
    titolo: "Prossimamente",
    descrizione: "Nuovo gioco in arrivo",
    categoria: "Coming Soon",
    immagine: "/placeholder.svg",
    url: "#",
    comingSoon: true,
  },
  {
    id: "coming-soon-2",
    titolo: "Prossimamente",
    descrizione: "Nuovo gioco in arrivo",
    categoria: "Coming Soon",
    immagine: "/placeholder.svg",
    url: "#",
    comingSoon: true,
  },
  {
    id: "coming-soon-3",
    titolo: "Prossimamente",
    descrizione: "Nuovo gioco in arrivo",
    categoria: "Coming Soon",
    immagine: "/placeholder.svg",
    url: "#",
    comingSoon: true,
  },
];

export default function Home() {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  return (
    <main className="min-h-screen bg-[#0f0f13] text-white">
      {/* Header stile ValoPlay */}
      <header className="bg-[#1a1a1f] border-b border-gray-800 sticky top-0 z-50 backdrop-blur-xl bg-opacity-95">
        <div className="max-w-[1400px] mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-8">
            {/* Logo Abdul Game */}
            <Link href="/" className="flex items-center gap-3 group">
              <div className="relative">
                <div className="absolute inset-0 bg-gradient-to-r from-indigo-500 to-purple-500 rounded-xl blur-md opacity-75 group-hover:opacity-100 transition"></div>
                <div className="relative w-10 h-10 bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 rounded-xl flex items-center justify-center">
                  <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
              </div>
              <span className="text-xl font-black tracking-tight">Abdul Game</span>
            </Link>

            {/* Search bar */}
            <div className="hidden md:block">
              <div className="relative">
                <input
                  type="text"
                  placeholder="Ricerca giochi e le categorie"
                  className="w-64 bg-[#0f0f13] border border-gray-700 rounded-lg px-4 py-2 pl-10 text-sm focus:outline-none focus:border-indigo-500 transition"
                />
                <svg className="w-5 h-5 text-gray-500 absolute left-3 top-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-emerald-500/10 border border-emerald-500/20 rounded-lg">
              <div className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse"></div>
              <span className="text-sm font-semibold text-emerald-400">Online</span>
            </div>
          </div>
        </div>
      </header>

      <div className="max-w-[1400px] mx-auto px-6 py-8">
        {/* Continua a giocare */}
        <section className="mb-12">
          <div className="flex items-center gap-2 mb-6">
            <h2 className="text-2xl font-bold">Continua a giocare</h2>
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </div>
          <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-hide">
            {giochi.filter(g => !g.comingSoon).map((gioco) => (
              <Link
                key={gioco.id}
                href={gioco.url}
                className="flex-shrink-0 group"
              >
                <div className="w-32 h-32 bg-[#1a1a1f] rounded-2xl overflow-hidden border border-gray-800 hover:border-indigo-500 transition-all duration-300 hover:scale-105 relative">
                  <Image
                    src={gioco.immagine}
                    alt={gioco.titolo}
                    fill
                    className="object-cover"
                  />
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Banner promozionale */}
        <section className="mb-12">
          <div className="relative bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 rounded-2xl p-8 overflow-hidden">
            <div className="absolute inset-0 bg-[url('/noise.png')] opacity-10"></div>
            <div className="relative z-10 flex items-center justify-between">
              <div className="flex items-center gap-4">
                <svg className="w-12 h-12 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
                <div>
                  <h3 className="text-2xl font-black mb-1">GIOCA SENZA LIMITI</h3>
                  <p className="text-white/80">Avvio istantaneo da browser, zero download richiesti</p>
                </div>
              </div>
              <button className="hidden lg:block px-8 py-3 bg-yellow-400 hover:bg-yellow-300 text-black font-bold rounded-xl transition-all hover:scale-105 shadow-2xl shadow-yellow-400/50">
                Esplora i nuovi
              </button>
              <button className="lg:hidden p-3 bg-white/10 hover:bg-white/20 rounded-xl transition">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        </section>

        {/* Scelti per te */}
        <section className="mb-12">
          <h2 className="text-2xl font-bold mb-6">Scelti per te</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            {/* Card grande featured */}
            {giochi.filter(g => g.featured).map((gioco) => (
              <Link
                key={gioco.id}
                href={gioco.url}
                className="group relative"
                onMouseEnter={() => setHoveredId(gioco.id)}
                onMouseLeave={() => setHoveredId(null)}
              >
                <div className="relative h-80 bg-[#1a1a1f] rounded-2xl overflow-hidden border border-gray-800 hover:border-indigo-500 transition-all duration-500">
                  <Image
                    src={gioco.immagine}
                    alt={gioco.titolo}
                    fill
                    className="object-cover transition-transform duration-700 group-hover:scale-110"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-transparent opacity-80"></div>
                  <div className="absolute bottom-0 left-0 right-0 p-6">
                    <h3 className="text-3xl font-bold mb-2 group-hover:text-indigo-300 transition">{gioco.titolo}</h3>
                    <p className="text-gray-400 text-sm">{gioco.categoria}</p>
                  </div>
                  {hoveredId === gioco.id && (
                    <div className="absolute inset-0 border-2 border-indigo-500 rounded-2xl pointer-events-none"></div>
                  )}
                </div>
              </Link>
            ))}

            {/* Card medie */}
            {giochi.filter(g => !g.featured && !g.comingSoon).slice(0, 2).map((gioco) => (
              <Link
                key={gioco.id}
                href={gioco.url}
                className="group relative"
                onMouseEnter={() => setHoveredId(gioco.id)}
                onMouseLeave={() => setHoveredId(null)}
              >
                <div className="relative h-80 bg-[#1a1a1f] rounded-2xl overflow-hidden border border-gray-800 hover:border-indigo-500 transition-all duration-500">
                  <Image
                    src={gioco.immagine}
                    alt={gioco.titolo}
                    fill
                    className="object-cover transition-transform duration-700 group-hover:scale-110"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-transparent opacity-80"></div>
                  <div className="absolute bottom-0 left-0 right-0 p-6">
                    <h3 className="text-2xl font-bold mb-2 group-hover:text-indigo-300 transition">{gioco.titolo}</h3>
                    <p className="text-gray-400 text-sm">{gioco.categoria}</p>
                  </div>
                  {hoveredId === gioco.id && (
                    <div className="absolute inset-0 border-2 border-indigo-500 rounded-2xl pointer-events-none"></div>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Consigliati */}
        <section className="mb-12">
          <h2 className="text-2xl font-bold mb-6">Consigliati</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            {giochi.slice(0, 4).map((gioco) => (
              <Link
                key={gioco.id}
                href={gioco.url}
                className={`group relative ${gioco.comingSoon ? "cursor-not-allowed opacity-50" : ""}`}
                onClick={(e) => gioco.comingSoon && e.preventDefault()}
                onMouseEnter={() => setHoveredId(gioco.id)}
                onMouseLeave={() => setHoveredId(null)}
              >
                <div className="relative aspect-square bg-[#1a1a1f] rounded-2xl overflow-hidden border border-gray-800 hover:border-indigo-500 transition-all duration-500">
                  <Image
                    src={gioco.immagine}
                    alt={gioco.titolo}
                    fill
                    className="object-cover transition-transform duration-700 group-hover:scale-110"
                  />
                  {gioco.comingSoon && (
                    <div className="absolute inset-0 bg-black/70 flex items-center justify-center backdrop-blur-sm">
                      <span className="text-gray-400 font-bold">Prossimamente</span>
                    </div>
                  )}
                </div>
                <div className="mt-3">
                  <h3 className="font-bold group-hover:text-indigo-300 transition">{gioco.titolo}</h3>
                  <p className="text-sm text-gray-500">{gioco.categoria}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <style jsx global>{`
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
        .scrollbar-hide {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
      `}</style>
    </main>
  );
}
