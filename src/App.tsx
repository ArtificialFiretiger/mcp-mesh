/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
 
import React, { useState } from 'react';
import {
  Globe2,
  Sparkles,
  Copy,
  Check,
  Heart,
  RefreshCw,
  Sun,
  Moon,
  MessageCircle
} from 'lucide-react';

interface Greeting {
  language: string;
  native: string;
  flag: string;
  text: (name: string) => string;
}

const GREETINGS: Greeting[] = [
  { language: 'English', native: 'English', flag: '🇬🇧', text: (name) => `Hello, ${name}!` },
  { language: 'Spanish', native: 'Español', flag: '🇪🇸', text: (name) => `¡Hola, ${name}!` },
  { language: 'French', native: 'Français', flag: '🇫🇷', text: (name) => `Bonjour, ${name} !` },
  { language: 'Japanese', native: '日本語', flag: '🇯🇵', text: (name) => `こんにちは、${name}さん！` },
  { language: 'German', native: 'Deutsch', flag: '🇩🇪', text: (name) => `Hallo, ${name}!` },
  { language: 'Italian', native: 'Italiano', flag: '🇮🇹', text: (name) => `Ciao, ${name}!` },
  { language: 'Portuguese', native: 'Português', flag: '🇧🇷', text: (name) => `Olá, ${name}!` },
  { language: 'Hindi', native: 'हिन्दी', flag: '🇮🇳', text: (name) => `नमस्ते, ${name}!` },
  { language: 'Korean', native: '한국어', flag: '🇰🇷', text: (name) => `안녕하세요, ${name}!` },
  { language: 'Arabic', native: 'العربية', flag: '🇸🇦', text: (name) => `مرحباً يا ${name}!` },
];

export default function App() {
  const [name, setName] = useState('World');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [copied, setCopied] = useState(false);
  const [likes, setLikes] = useState(0);
  const [isDark, setIsDark] = useState(true);

  const currentGreeting = GREETINGS[currentIndex];
  const greetingText = currentGreeting.text(name.trim() || 'World');

  const handleCopy = () => {
    navigator.clipboard.writeText(greetingText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRandom = () => {
    const next = (currentIndex + 1) % GREETINGS.length;
    setCurrentIndex(next);
  };

  return (
    <div
      className={`min-h-screen transition-colors duration-300 flex flex-col justify-between font-sans selection:bg-indigo-500 selection:text-white ${
        isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
      }`}
    >
      {/* Top Navbar */}
      <header className={`border-b px-6 py-4 flex items-center justify-between backdrop-blur sticky top-0 z-50 ${
        isDark ? 'border-slate-800/80 bg-slate-950/70' : 'border-slate-200/80 bg-white/70'
      }`}>
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-gradient-to-tr from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/20">
            <Globe2 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight">Hello World</h1>
            <p className="text-xs opacity-60">Simple, friendly, and global</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsDark(!isDark)}
            aria-label="Toggle theme"
            className={`p-2 rounded-xl border transition-all ${
              isDark
                ? 'border-slate-800 bg-slate-900 text-slate-300 hover:text-white hover:border-slate-700'
                : 'border-slate-200 bg-white text-slate-600 hover:text-black hover:border-slate-300 shadow-sm'
            }`}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Hero / Main Greeting Card */}
      <main className="flex-1 flex flex-col items-center justify-center p-6 max-w-4xl mx-auto w-full">
        <div className="w-full flex flex-col items-center text-center space-y-8">
          {/* Badge */}
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
            <Sparkles className="w-3.5 h-3.5 animate-pulse" />
            <span>{currentGreeting.flag} {currentGreeting.language} ({currentGreeting.native})</span>
          </div>

          {/* Big Greeting Display */}
          <div className="relative py-4 px-2">
            <h2 className="text-4xl sm:text-6xl md:text-7xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 bg-clip-text text-transparent drop-shadow-sm select-all">
              {greetingText}
            </h2>
          </div>

          {/* Action Row */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={handleCopy}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-medium text-sm transition-all border ${
                isDark
                  ? 'bg-slate-900 border-slate-800 hover:border-slate-700 text-slate-200'
                  : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800 shadow-sm'
              }`}
            >
              {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Copied!' : 'Copy Greeting'}</span>
            </button>

            <button
              onClick={handleRandom}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-medium text-sm transition-all bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/25"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Next Language</span>
            </button>

            <button
              onClick={() => setLikes(likes + 1)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-medium text-sm transition-all border ${
                isDark
                  ? 'bg-slate-900 border-slate-800 hover:border-rose-500/40 text-slate-200'
                  : 'bg-white border-slate-200 hover:border-rose-300 text-slate-800 shadow-sm'
              }`}
            >
              <Heart className={`w-4 h-4 ${likes > 0 ? 'text-rose-500 fill-rose-500' : 'text-slate-400'}`} />
              <span>{likes > 0 ? `${likes} Smiles` : 'Send a Smile'}</span>
            </button>
          </div>

          {/* Interactive Personalization Card */}
          <div className={`mt-8 w-full max-w-md p-5 rounded-2xl border text-left space-y-4 ${
            isDark ? 'bg-slate-900/60 border-slate-800/80' : 'bg-white border-slate-200 shadow-md'
          }`}>
            <div>
              <label htmlFor="name-input" className="block text-xs font-semibold uppercase tracking-wider opacity-60 mb-1.5">
                Personalize Greeting
              </label>
              <div className="relative">
                <input
                  id="name-input"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter a name (e.g. World, Friend, Alex)..."
                  className={`w-full px-3.5 py-2.5 rounded-xl text-sm border focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all ${
                    isDark
                      ? 'bg-slate-950 border-slate-800 text-white placeholder-slate-600'
                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                  }`}
                />
              </div>
            </div>

            {/* Language Quick Pills */}
            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider opacity-60 mb-2">
                Choose Language
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
                {GREETINGS.map((item, idx) => (
                  <button
                    key={item.language}
                    onClick={() => setCurrentIndex(idx)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
                      currentIndex === idx
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : isDark
                        ? 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                        : 'bg-slate-100 text-slate-700 hover:text-black border border-slate-200'
                    }`}
                  >
                    <span>{item.flag}</span>
                    <span>{item.language}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className={`border-t py-4 px-6 text-center text-xs opacity-60 ${
        isDark ? 'border-slate-900' : 'border-slate-200'
      }`}>
        <p>Built with React & Vite • Hello World</p>
      </footer>
    </div>
  );
}
