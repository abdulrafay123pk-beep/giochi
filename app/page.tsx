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
    immagine: "/Abdulcraft_image.jpeg",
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
    <main className="min-h-screen bg-[#0f0f13] text-white flex">
      {/* Sidebar laterale stile ValoPlay */}
      <aside className="hidden lg:flex w-16 bg-[#1a1a1f] border-r border-gray-800 flex-col items-center py-6 gap-4 fixed left-0 top-0 h-screen z-50">
        {/* Menu hamburger */}
        <button className="w-10 h-10 rounded-lg bg-[#0f0f13] flex items-center justify-center hover:bg-indigo-600 transition group">
          <svg className="w-5 h-5 text-gray-400 group-hover:text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        {/* Logo Abdul Game */}
        <Link href="/" className="w-10 h-10 rounded-lg bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 flex items-center justify-center group relative">
          <div className="absolute inset-0 bg-gradient-to-br from-indigo-600 to-purple-600 rounded-lg blur opacity-0 group-hover:opacity-75 transition"></div>
          <svg className="w-6 h-6 text-white relative z-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </Link>

        {/* Icone menu */}
        <div className="flex flex-col gap-2 mt-4">
          <button className="w-10 h-10 rounded-lg bg-indigo-600 flex items-center justify-center group relative">
            <div className="absolute left-0 w-1 h-full bg-indigo-400 rounded-r"></div>
            <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
            </svg>
          </button>

          <button className="w-10 h-10 rounded-lg hover:bg-[#0f0f13] flex items-center justify-center group transition">
            <svg className="w-5 h-5 text-gray-400 group-hover:text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </button>

          <button className="w-10 h-10 rounded-lg hover:bg-[#0f0f13] flex items-center justify-center group transition">
            <svg className="w-5 h-5 text-gray-400 group-hover:text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
            </svg>
          </button>

          <button className="w-10 h-10 rounded-lg hover:bg-[#0f0f13] flex items-center justify-center group transition">
            <svg className="w-5 h-5 text-gray-400 group-hover:text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </button>

          <button className="w-10 h-10 rounded-lg hover:bg-[#0f0f13] flex items-center justify-center group transition">
            <svg className="w-5 h-5 text-gray-400 group-hover:text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </button>

          <button className="w-10 h-10 rounded-lg hover:bg-[#0f0f13] flex items-center justify-center group transition">
            <svg className="w-5 h-5 text-gray-400 group-hover:text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
            </svg>
          </button>

          <button className="w-10 h-10 rounded-lg hover:bg-[#0f0f13] flex items-center justify-center group transition">
            <svg className="w-5 h-5 text-gray-400 group-hover:text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
            </svg>
          </button>

          <button className="w-10 h-10 rounded-lg hover:bg-[#0f0f13] flex items-center justify-center group transition">
            <svg className="w-5 h-5 text-gray-400 group-hover:text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
          </button>

          <button className="w-10 h-10 rounded-lg hover:bg-[#0f0f13] flex items-center justify-center group transition">
            <svg className="w-5 h-5 text-gray-400 group-hover:text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
          </button>

          <button className="w-10 h-10 rounded-lg hover:bg-[#0f0f13] flex items-center justify-center group transition">
            <svg className="w-5 h-5 text-gray-400 group-hover:text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
            </svg>
          </button>
        </div>

        {/* Icone in basso */}
        <div className="mt-auto flex flex-col gap-2">
          <button className="w-10 h-10 rounded-lg hover:bg-[#0f0f13] flex items-center justify-center group transition">
            <svg className="w-5 h-5 text-gray-400 group-hover:text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>
        </div>
      </aside>

      {/* Contenuto principale con padding per la sidebar */}
      <div className="flex-1 lg:ml-16">
      {/* Header stile ValoPlay */}
      <header className="bg-[#1a1a1f] border-b border-gray-800 sticky top-0 z-40 backdrop-blur-xl bg-opacity-95">
        <div className="max-w-[1400px] mx-auto px-6 py-4 flex items-center justify-between gap-8">
          {/* Logo Abdul Game */}
          <Link href="/" className="flex items-center gap-3 group flex-shrink-0">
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

          {/* Search bar centrata */}
          <div className="flex-1 max-w-2xl mx-auto">
            <div className="relative">
              <input
                type="text"
                placeholder="Ricerca giochi e le categorie"
                className="w-full bg-[#0f0f13] border border-gray-700 rounded-lg px-4 py-2 pl-10 text-sm focus:outline-none focus:border-indigo-500 transition"
              />
              <svg className="w-5 h-5 text-gray-500 absolute left-3 top-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
          </div>

          {/* Icone a destra */}
          <div className="flex items-center gap-3 flex-shrink-0">
            {/* Icona utenti/amici */}
            <button className="w-10 h-10 rounded-full bg-[#2a2a2f] hover:bg-[#3a3a3f] flex items-center justify-center transition relative">
              <svg className="w-5 h-5 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
            </button>

            {/* Icona segnalibri */}
            <button className="w-10 h-10 rounded-full bg-[#2a2a2f] hover:bg-[#3a3a3f] flex items-center justify-center transition relative">
              <svg className="w-5 h-5 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
              </svg>
            </button>

            {/* Icona notifiche */}
            <button className="w-10 h-10 rounded-full bg-[#2a2a2f] hover:bg-[#3a3a3f] flex items-center justify-center transition relative">
              <svg className="w-5 h-5 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full border-2 border-[#1a1a1f]"></span>
            </button>

            {/* Avatar con badge */}
            <button className="relative">
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-purple-600 to-indigo-600 flex items-center justify-center ring-2 ring-yellow-400 hover:ring-yellow-300 transition">
                <span className="text-sm font-bold text-white">A</span>
              </div>
              <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-purple-600 rounded-full border-2 border-[#1a1a1f] flex items-center justify-center">
                <svg className="w-3 h-3 text-yellow-400" fill="currentColor" viewBox="0 0 20 20">
                  <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                </svg>
              </div>
            </button>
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
