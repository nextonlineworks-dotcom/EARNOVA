import React, { useState, useEffect } from 'react';
import { BookOpen, Compass, Feather, Flame, Globe, Lightbulb, Sparkles, Award, Landmark, Leaf, Star, Zap } from 'lucide-react';
import { cn } from '../lib/utils';

export type BookPaletteKey =
  | 'navy'
  | 'emerald'
  | 'burgundy'
  | 'slate'
  | 'indigo'
  | 'terracotta'
  | 'teal'
  | 'espresso'
  | 'cobalt'
  | 'plum'
  | 'olive'
  | 'obsidian';

export type BookLayoutStyle = 'classic' | 'band' | 'split' | 'minimal' | 'editorial';

export interface BookCatalogItem {
  id: string;
  baseTaskId: string;
  title: string;
  author: string;
  genre: string;
  year: number;
  pages: number;
  synopsis: string;
  palette: BookPaletteKey;
  layout: BookLayoutStyle;
  iconIndex: number;
  commission: number;
  category: string;
  coverId?: number;
  coverUrl?: string;
  coverUrlLarge?: string;
  edition?: string;
}

const PALETTES: Record<
  BookPaletteKey,
  { bg: string; accent: string; text: string; sub: string; border: string; band: string; emblem: string }
> = {
  navy: {
    bg: 'bg-gradient-to-br from-[#0f1f3d] via-[#172c54] to-[#0a1428]',
    accent: 'text-amber-300',
    text: 'text-amber-50',
    sub: 'text-amber-200/80',
    border: 'border-amber-300/35',
    band: 'bg-amber-400 text-[#0f1f3d]',
    emblem: 'bg-amber-300/15 text-amber-300 border-amber-300/30',
  },
  emerald: {
    bg: 'bg-gradient-to-br from-[#0c3528] via-[#124d3a] to-[#072119]',
    accent: 'text-emerald-200',
    text: 'text-[#f8f5ec]',
    sub: 'text-emerald-100/80',
    border: 'border-emerald-200/30',
    band: 'bg-[#f4ecd8] text-[#0c3528]',
    emblem: 'bg-emerald-200/15 text-emerald-100 border-emerald-200/30',
  },
  burgundy: {
    bg: 'bg-gradient-to-br from-[#4d1220] via-[#6b1a2c] to-[#2e0a12]',
    accent: 'text-rose-200',
    text: 'text-[#fdf6f0]',
    sub: 'text-rose-100/80',
    border: 'border-amber-200/35',
    band: 'bg-amber-100 text-[#4d1220]',
    emblem: 'bg-amber-200/15 text-amber-100 border-amber-200/30',
  },
  slate: {
    bg: 'bg-gradient-to-br from-[#1f2937] via-[#334155] to-[#0f172a]',
    accent: 'text-amber-400',
    text: 'text-white',
    sub: 'text-slate-300',
    border: 'border-amber-400/30',
    band: 'bg-amber-400 text-slate-950',
    emblem: 'bg-amber-400/15 text-amber-300 border-amber-400/30',
  },
  indigo: {
    bg: 'bg-gradient-to-br from-[#1e1b4b] via-[#312e81] to-[#131130]',
    accent: 'text-sky-200',
    text: 'text-white',
    sub: 'text-indigo-200/85',
    border: 'border-sky-200/30',
    band: 'bg-sky-200 text-indigo-950',
    emblem: 'bg-white/10 text-sky-200 border-sky-200/30',
  },
  terracotta: {
    bg: 'bg-gradient-to-br from-[#7c2d12] via-[#9a3412] to-[#431407]',
    accent: 'text-orange-100',
    text: 'text-[#fff7ed]',
    sub: 'text-orange-200/85',
    border: 'border-orange-200/35',
    band: 'bg-[#fef3c7] text-[#7c2d12]',
    emblem: 'bg-orange-100/15 text-orange-100 border-orange-200/35',
  },
  teal: {
    bg: 'bg-gradient-to-br from-[#0f3d44] via-[#155e63] to-[#082429]',
    accent: 'text-cyan-200',
    text: 'text-[#f0fdfa]',
    sub: 'text-cyan-100/80',
    border: 'border-cyan-200/30',
    band: 'bg-[#fef9c3] text-[#0f3d44]',
    emblem: 'bg-cyan-200/15 text-cyan-100 border-cyan-200/30',
  },
  espresso: {
    bg: 'bg-gradient-to-br from-[#3b2517] via-[#523420] to-[#21140b]',
    accent: 'text-amber-200',
    text: 'text-[#fdf8ef]',
    sub: 'text-amber-100/75',
    border: 'border-amber-200/35',
    band: 'bg-[#f5e6c8] text-[#3b2517]',
    emblem: 'bg-amber-200/15 text-amber-200 border-amber-200/30',
  },
  cobalt: {
    bg: 'bg-gradient-to-br from-[#173a8a] via-[#1d4ed8] to-[#0e2255]',
    accent: 'text-blue-100',
    text: 'text-white',
    sub: 'text-blue-100/80',
    border: 'border-white/30',
    band: 'bg-white text-[#173a8a]',
    emblem: 'bg-white/15 text-white border-white/30',
  },
  plum: {
    bg: 'bg-gradient-to-br from-[#3b1544] via-[#581c67] to-[#210b26]',
    accent: 'text-pink-200',
    text: 'text-fuchsia-50',
    sub: 'text-pink-100/80',
    border: 'border-pink-200/30',
    band: 'bg-pink-100 text-[#3b1544]',
    emblem: 'bg-pink-200/15 text-pink-100 border-pink-200/30',
  },
  olive: {
    bg: 'bg-gradient-to-br from-[#2d3b1e] via-[#3f5228] to-[#1a2211]',
    accent: 'text-lime-200',
    text: 'text-[#f7f7ee]',
    sub: 'text-lime-100/75',
    border: 'border-lime-200/30',
    band: 'bg-[#f4f1df] text-[#2d3b1e]',
    emblem: 'bg-lime-200/15 text-lime-100 border-lime-200/30',
  },
  obsidian: {
    bg: 'bg-gradient-to-br from-[#18181b] via-[#27272a] to-[#09090b]',
    accent: 'text-orange-300',
    text: 'text-zinc-50',
    sub: 'text-zinc-300',
    border: 'border-orange-300/30',
    band: 'bg-orange-300 text-zinc-950',
    emblem: 'bg-orange-300/15 text-orange-200 border-orange-300/30',
  },
};

const PALETTE_KEYS = Object.keys(PALETTES) as BookPaletteKey[];
const LAYOUT_STYLES: BookLayoutStyle[] = ['classic', 'band', 'split', 'minimal', 'editorial'];
const BOOK_ICONS = [
  BookOpen, Compass, Feather, Flame, Globe, Lightbulb, Sparkles, Award, Landmark, Leaf, Star, Zap,
];

export function buildOpenLibraryCoverUrl(coverId: number, size: 'M' | 'L' = 'M'): string {
  return `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg?default=false`;
}

interface SeedBook {
  title: string;
  author: string;
  genre: string;
  year: number;
  pages: number;
  synopsis: string;
  coverId: number;
  palette: BookPaletteKey;
  layout: BookLayoutStyle;
}

// 60 real published books with exact verified Open Library cover IDs
const SEED_BOOKS: SeedBook[] = [
  { title: 'Atomic Habits', author: 'James Clear', genre: 'Self-Growth', year: 2018, pages: 320, synopsis: 'A practical framework for building tiny daily habits that compound into extraordinary long-term change.', coverId: 12539702, palette: 'navy', layout: 'classic' },
  { title: 'The Psychology of Money', author: 'Morgan Housel', genre: 'Finance', year: 2020, pages: 256, synopsis: 'Nineteen short stories exploring the strange ways people think about wealth, risk, and contentment.', coverId: 15218642, palette: 'emerald', layout: 'editorial' },
  { title: 'Deep Work', author: 'Cal Newport', genre: 'Productivity', year: 2016, pages: 296, synopsis: 'Rules for focused success in a distracted world through deliberate, uninterrupted concentration.', coverId: 7988607, palette: 'obsidian', layout: 'band' },
  { title: 'The Alchemist', author: 'Paulo Coelho', genre: 'Fiction', year: 1988, pages: 208, synopsis: 'A shepherd travels across the desert in search of treasure and discovers his personal legend.', coverId: 11556106, palette: 'terracotta', layout: 'split' },
  { title: 'Sapiens', author: 'Yuval Noah Harari', genre: 'History', year: 2014, pages: 464, synopsis: 'A sweeping history of humankind from early foraging bands to modern global civilizations.', coverId: 8634250, palette: 'espresso', layout: 'minimal' },
  { title: 'Rich Dad Poor Dad', author: 'Robert Kiyosaki', genre: 'Wealth', year: 1997, pages: 336, synopsis: 'Key lessons comparing two mindsets about income, assets, liabilities, and financial literacy.', coverId: 8315302, palette: 'plum', layout: 'band' },
  { title: 'Meditations', author: 'Marcus Aurelius', genre: 'Philosophy', year: 180, pages: 254, synopsis: 'Timeless private reflections on resilience, humility, clarity, and living with steady purpose.', coverId: 13202688, palette: 'burgundy', layout: 'classic' },
  { title: 'Think and Grow Rich', author: 'Napoleon Hill', genre: 'Mindset', year: 1937, pages: 238, synopsis: 'Classic principles of goal setting, persistence, and turning focused ambition into achievement.', coverId: 14542536, palette: 'cobalt', layout: 'editorial' },
  { title: 'Zero to One', author: 'Peter Thiel', genre: 'Business', year: 2014, pages: 224, synopsis: 'Notes on building original companies that create entirely new value instead of copying the past.', coverId: 9002334, palette: 'slate', layout: 'minimal' },
  { title: 'The Lean Startup', author: 'Eric Ries', genre: 'Startup', year: 2011, pages: 336, synopsis: 'Validated learning, rapid experimentation, and iterative product building for uncertain markets.', coverId: 7104760, palette: 'teal', layout: 'split' },
  { title: 'Essentialism', author: 'Greg McKeown', genre: 'Focus', year: 2014, pages: 272, synopsis: 'The disciplined pursuit of less — identifying what truly matters and eliminating the rest.', coverId: 7285986, palette: 'olive', layout: 'minimal' },
  { title: 'Dune', author: 'Frank Herbert', genre: 'Sci-Fi', year: 1965, pages: 688, synopsis: 'An epic tale of desert survival, strategy, ecology, and destiny on the planet Arrakis.', coverId: 11481354, palette: 'terracotta', layout: 'classic' },
  { title: 'Educated', author: 'Tara Westover', genre: 'Memoir', year: 2018, pages: 352, synopsis: 'An unforgettable memoir about self-invention, resilience, and the transformative power of learning.', coverId: 8314077, palette: 'indigo', layout: 'editorial' },
  { title: 'The Art of War', author: 'Sun Tzu', genre: 'Strategy', year: -500, pages: 128, synopsis: 'Ancient maxims on preparation, calm judgment, and winning through wisdom over force.', coverId: 4849549, palette: 'burgundy', layout: 'band' },
  { title: "Man's Search for Meaning", author: 'Viktor Frankl', genre: 'Psychology', year: 1946, pages: 184, synopsis: 'Profound insights into how discovering purpose sustains the human spirit through adversity.', coverId: 11203708, palette: 'slate', layout: 'classic' },
  { title: 'Thinking, Fast and Slow', author: 'Daniel Kahneman', genre: 'Science', year: 2011, pages: 499, synopsis: 'An illuminating tour of the two systems that drive intuition, bias, and deliberate reasoning.', coverId: 13290711, palette: 'cobalt', layout: 'split' },
  { title: 'The Silent Patient', author: 'Alex Michaelides', genre: 'Mystery', year: 2019, pages: 336, synopsis: 'A gripping psychological thriller centered on a celebrated painter who stops speaking.', coverId: 9407338, palette: 'obsidian', layout: 'minimal' },
  { title: 'Grit', author: 'Angela Duckworth', genre: 'Self-Growth', year: 2016, pages: 352, synopsis: 'Why passion and perseverance over the long haul often outlast raw talent alone.', coverId: 7438753, palette: 'emerald', layout: 'band' },
  { title: 'Shoe Dog', author: 'Phil Knight', genre: 'Biography', year: 2016, pages: 400, synopsis: 'A candid memoir tracing the chaotic early years of building an iconic global brand.', coverId: 8858487, palette: 'navy', layout: 'split' },
  { title: 'The Design of Everyday Things', author: 'Don Norman', genre: 'Design', year: 1988, pages: 368, synopsis: 'How thoughtful visual cues and feedback make everyday objects intuitive and delightful.', coverId: 10007224, palette: 'teal', layout: 'editorial' },
  { title: 'The Midnight Library', author: 'Matt Haig', genre: 'Fiction', year: 2020, pages: 304, synopsis: 'Between life and death sits a library offering infinite books of alternate lives.', coverId: 10313767, palette: 'indigo', layout: 'classic' },
  { title: 'Range', author: 'David Epstein', genre: 'Learning', year: 2019, pages: 352, synopsis: 'Why broad curiosity and diverse experiences often triumph in a specialized world.', coverId: 8782615, palette: 'olive', layout: 'band' },
  { title: 'Clean Code', author: 'Robert C. Martin', genre: 'Technology', year: 2008, pages: 464, synopsis: 'Timeless craftsmanship practices for writing readable, maintainable, dependable software.', coverId: 8065615, palette: 'obsidian', layout: 'editorial' },
  { title: 'The Intelligent Investor', author: 'Benjamin Graham', genre: 'Investing', year: 1949, pages: 640, synopsis: 'Foundational wisdom on value investing, margin of safety, and disciplined temperament.', coverId: 36434, palette: 'emerald', layout: 'classic' },
  { title: 'Born a Crime', author: 'Trevor Noah', genre: 'Memoir', year: 2016, pages: 304, synopsis: 'Humorous and moving stories of growing up with wit, courage, and resourcefulness.', coverId: 8294078, palette: 'espresso', layout: 'split' },
  { title: 'The 48 Laws of Power', author: 'Robert Greene', genre: 'Strategy', year: 1998, pages: 452, synopsis: 'Historical portraits examining influence, foresight, diplomacy, and human ambition.', coverId: 6424160, palette: 'burgundy', layout: 'editorial' },
  { title: 'Cosmos', author: 'Carl Sagan', genre: 'Astronomy', year: 1980, pages: 384, synopsis: 'A poetic journey through galaxies, science, and humanity’s place among the stars.', coverId: 8283901, palette: 'navy', layout: 'minimal' },
  { title: 'Start with Why', author: 'Simon Sinek', genre: 'Leadership', year: 2009, pages: 256, synopsis: 'How inspiring leaders earn lasting trust by leading with clear purpose before tactics.', coverId: 6395237, palette: 'cobalt', layout: 'band' },
  { title: 'Pride and Prejudice', author: 'Jane Austen', genre: 'Classic', year: 1813, pages: 432, synopsis: 'A witty comedy of manners exploring first impressions, independence, and affection.', coverId: 14348537, palette: 'plum', layout: 'classic' },
  { title: 'Make Time', author: 'Jake Knapp', genre: 'Productivity', year: 2018, pages: 304, synopsis: 'Simple daily tactics for carving out energy and attention for one meaningful highlight.', coverId: 14179816, palette: 'teal', layout: 'minimal' },
  { title: 'Principles', author: 'Ray Dalio', genre: 'Economics', year: 2017, pages: 592, synopsis: 'Clear decision-making frameworks drawn from decades studying economic cycles and teams.', coverId: 8315355, palette: 'slate', layout: 'classic' },
  { title: 'The Creative Act', author: 'Rick Rubin', genre: 'Creativity', year: 2023, pages: 432, synopsis: 'A meditative guide to noticing, experimenting, and bringing fresh ideas to life.', coverId: 13316390, palette: 'obsidian', layout: 'split' },
  { title: 'The 7 Habits of Highly Effective People', author: 'Stephen R. Covey', genre: 'Leadership', year: 1989, pages: 374, synopsis: 'Character-driven principles for personal responsibility, vision, and meaningful collaboration.', coverId: 10858579, palette: 'navy', layout: 'band' },
  { title: 'How to Win Friends and Influence People', author: 'Dale Carnegie', genre: 'Communication', year: 1936, pages: 280, synopsis: 'Enduring lessons on genuine empathy, listening well, and building strong relationships.', coverId: 13314878, palette: 'terracotta', layout: 'classic' },
  { title: 'The Power of Now', author: 'Eckhart Tolle', genre: 'Mindfulness', year: 1997, pages: 224, synopsis: 'A guide to stepping out of anxious thought loops and living fully in the present moment.', coverId: 551262, palette: 'cobalt', layout: 'minimal' },
  { title: 'The Subtle Art of Not Giving a F*ck', author: 'Mark Manson', genre: 'Self-Growth', year: 2016, pages: 224, synopsis: 'A blunt, refreshing approach to choosing what truly deserves your time and care.', coverId: 8231990, palette: 'terracotta', layout: 'band' },
  { title: '1984', author: 'George Orwell', genre: 'Classic', year: 1949, pages: 328, synopsis: 'A chilling dystopian classic exploring surveillance, truth, and individual freedom.', coverId: 9267242, palette: 'obsidian', layout: 'classic' },
  { title: 'To Kill a Mockingbird', author: 'Harper Lee', genre: 'Classic', year: 1960, pages: 320, synopsis: 'A timeless portrait of conscience, courage, and justice seen through young eyes.', coverId: 14351077, palette: 'espresso', layout: 'editorial' },
  { title: 'The Great Gatsby', author: 'F. Scott Fitzgerald', genre: 'Classic', year: 1925, pages: 180, synopsis: 'A glittering Jazz Age story of ambition, longing, and the illusion of the American dream.', coverId: 10590366, palette: 'navy', layout: 'classic' },
  { title: 'The Hobbit', author: 'J. R. R. Tolkien', genre: 'Fantasy', year: 1937, pages: 310, synopsis: 'A reluctant homebody embarks on an unforgettable quest for dragon-guarded treasure.', coverId: 14627509, palette: 'emerald', layout: 'split' },
  { title: "Harry Potter and the Philosopher's Stone", author: 'J. K. Rowling', genre: 'Fantasy', year: 1997, pages: 302, synopsis: 'An ordinary boy discovers a hidden world of magic, friendship, and wonder.', coverId: 15155833, palette: 'burgundy', layout: 'classic' },
  { title: 'The Catcher in the Rye', author: 'J. D. Salinger', genre: 'Classic', year: 1951, pages: 240, synopsis: 'A candid coming-of-age journey through New York City on the edge of adulthood.', coverId: 9273490, palette: 'terracotta', layout: 'minimal' },
  { title: 'Brave New World', author: 'Aldous Huxley', genre: 'Sci-Fi', year: 1932, pages: 238, synopsis: 'A prophetic vision of a engineered society where comfort replaces curiosity and meaning.', coverId: 8231823, palette: 'indigo', layout: 'band' },
  { title: 'Fahrenheit 451', author: 'Ray Bradbury', genre: 'Sci-Fi', year: 1953, pages: 190, synopsis: 'A future where books are outlawed, and one fireman begins to question everything.', coverId: 12993656, palette: 'burgundy', layout: 'split' },
  { title: 'Animal Farm', author: 'George Orwell', genre: 'Classic', year: 1945, pages: 128, synopsis: 'A sharp fable examining idealism, power, and the fragility of equality.', coverId: 11261770, palette: 'olive', layout: 'editorial' },
  { title: 'The Lord of the Rings', author: 'J. R. R. Tolkien', genre: 'Fantasy', year: 1954, pages: 1193, synopsis: 'An epic fellowship sets out across Middle-earth to destroy an ancient ring of power.', coverId: 14625765, palette: 'espresso', layout: 'classic' },
  { title: 'The Little Prince', author: 'Antoine de Saint-Exupéry', genre: 'Classic', year: 1943, pages: 96, synopsis: 'A poetic tale about friendship, wonder, and seeing what is essential with the heart.', coverId: 10746692, palette: 'teal', layout: 'minimal' },
  { title: 'The Four Agreements', author: 'Don Miguel Ruiz', genre: 'Mindset', year: 1997, pages: 144, synopsis: 'Four simple personal commitments designed to bring clarity, freedom, and inner peace.', coverId: 924521, palette: 'plum', layout: 'classic' },
  { title: "Can't Hurt Me", author: 'David Goggins', genre: 'Memoir', year: 2018, pages: 364, synopsis: 'A raw story of mental toughness, discipline, and overcoming self-imposed limits.', coverId: 8305903, palette: 'obsidian', layout: 'band' },
  { title: 'Outliers', author: 'Malcolm Gladwell', genre: 'Psychology', year: 2008, pages: 320, synopsis: 'Examining the hidden culture, timing, and practice behind extraordinary achievers.', coverId: 10021591, palette: 'slate', layout: 'editorial' },
  { title: 'The Pragmatic Programmer', author: 'Andrew Hunt', genre: 'Technology', year: 1999, pages: 352, synopsis: 'Practical habits and engineering wisdom for crafting adaptable, high-quality software.', coverId: 10143650, palette: 'navy', layout: 'split' },
  { title: 'A Brief History of Time', author: 'Stephen Hawking', genre: 'Science', year: 1988, pages: 241, synopsis: 'An accessible exploration of black holes, the Big Bang, and the nature of space and time.', coverId: 10432365, palette: 'indigo', layout: 'minimal' },
  { title: 'Becoming', author: 'Michelle Obama', genre: 'Biography', year: 2018, pages: 494, synopsis: 'An intimate, inspiring memoir tracing a journey from Chicago’s South Side to the world stage.', coverId: 8824664, palette: 'plum', layout: 'editorial' },
  { title: 'Steve Jobs', author: 'Walter Isaacson', genre: 'Biography', year: 2011, pages: 665, synopsis: 'A gripping biography of a relentless perfectionist who transformed technology and design.', coverId: 12374726, palette: 'obsidian', layout: 'classic' },
  { title: 'The Diary of a Young Girl', author: 'Anne Frank', genre: 'History', year: 1947, pages: 320, synopsis: 'The moving, deeply human diary of a young girl holding onto hope in hiding.', coverId: 13526331, palette: 'espresso', layout: 'classic' },
  { title: 'Crime and Punishment', author: 'Fyodor Dostoevsky', genre: 'Classic', year: 1866, pages: 581, synopsis: 'A psychological masterpiece probing guilt, conscience, and redemption in St. Petersburg.', coverId: 15183762, palette: 'burgundy', layout: 'band' },
  { title: 'The Odyssey', author: 'Homer', genre: 'Classic', year: -700, pages: 352, synopsis: 'The legendary ten-year voyage home filled with myth, wit, and perseverance.', coverId: 12474938, palette: 'cobalt', layout: 'classic' },
  { title: 'The Republic', author: 'Plato', genre: 'Philosophy', year: -380, pages: 324, synopsis: 'A foundational dialogue examining justice, leadership, education, and the ideal society.', coverId: 14377522, palette: 'olive', layout: 'editorial' },
  { title: "The Innovator's Dilemma", author: 'Clayton Christensen', genre: 'Business', year: 1997, pages: 286, synopsis: 'Why successful companies often miss disruptive waves — and how leaders can stay ahead.', coverId: 9274687, palette: 'slate', layout: 'split' },
  { title: 'Good to Great', author: 'Jim Collins', genre: 'Business', year: 2001, pages: 300, synopsis: 'Research-backed insights into why some organizations sustain remarkable leaps forward.', coverId: 7431270, palette: 'emerald', layout: 'band' },
];

const SEED_BY_TITLE = new Map<string, SeedBook>(
  SEED_BOOKS.map((b) => [b.title.trim().toLowerCase(), b])
);

const INFINITE_SUBJECT_QUERIES = [
  'bestseller',
  'classic literature',
  'psychology',
  'personal finance',
  'history',
  'science',
  'biography',
  'philosophy',
  'business strategy',
  'modern fiction',
  'self improvement',
  'astronomy',
];

function hashInt(n: number): number {
  let x = Math.imul((n | 0) + 1, 2654435761) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  return x;
}

export function buildGeneratedBook(index: number, commission: number): BookCatalogItem {
  const safeIndex = Math.max(0, Math.floor(Number(index) || 0));
  const seed = SEED_BOOKS[safeIndex % SEED_BOOKS.length];
  const cycle = Math.floor(safeIndex / SEED_BOOKS.length);
  return {
    id: `book-seed-${safeIndex}`,
    baseTaskId: `book-seed-${safeIndex}`,
    title: seed.title,
    author: seed.author,
    genre: seed.genre,
    year: seed.year,
    pages: seed.pages,
    synopsis: seed.synopsis,
    palette: seed.palette,
    layout: seed.layout,
    iconIndex: safeIndex % BOOK_ICONS.length,
    commission,
    category: 'BOOK RATING',
    coverId: seed.coverId,
    coverUrl: buildOpenLibraryCoverUrl(seed.coverId, 'M'),
    coverUrlLarge: buildOpenLibraryCoverUrl(seed.coverId, 'L'),
    edition: cycle > 0 ? `Ed. ${cycle + 1}` : undefined,
  };
}

/**
 * Fetches additional real books with exact published Open Library covers
 * so infinite vertical scrolling loads real book covers without repeating.
 */
export async function fetchRealBooksPage(pageIndex: number, commission: number): Promise<BookCatalogItem[]> {
  const safePage = Math.max(0, Math.floor(pageIndex));
  const queryTerm = INFINITE_SUBJECT_QUERIES[safePage % INFINITE_SUBJECT_QUERIES.length];
  const olPage = Math.floor(safePage / INFINITE_SUBJECT_QUERIES.length) + 1;
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(queryTerm)}&has_fulltext=true&limit=24&page=${olPage}&fields=key,title,author_name,first_publish_year,number_of_pages_median,cover_i`;

  const res = await fetch(url);
  if (!res.ok) return [];
  const data = await res.json();
  const docs: any[] = Array.isArray(data?.docs) ? data.docs : [];
  const out: BookCatalogItem[] = [];

  for (let i = 0; i < docs.length; i++) {
    const d = docs[i];
    const coverId = Number(d?.cover_i);
    const title = String(d?.title || '').trim();
    const author = Array.isArray(d?.author_name) && d.author_name[0] ? String(d.author_name[0]).trim() : '';
    if (!coverId || !Number.isFinite(coverId) || !title || !author) continue;
    const h = hashInt(coverId + i * 17);
    const keyPart = String(d.key || coverId).replace(/[^a-zA-Z0-9_-]/g, '');
    out.push({
      id: `ol-${keyPart}-${coverId}`,
      baseTaskId: `ol-${keyPart}-${coverId}`,
      title,
      author,
      genre: queryTerm.replace(/\b\w/g, (c) => c.toUpperCase()),
      year: Number(d.first_publish_year) || 2005,
      pages: Number(d.number_of_pages_median) || 280,
      synopsis: `Published work by ${author}. Select your rating and feedback tag below to earn your reward.`,
      palette: PALETTE_KEYS[h % PALETTE_KEYS.length],
      layout: LAYOUT_STYLES[h % LAYOUT_STYLES.length],
      iconIndex: h % BOOK_ICONS.length,
      commission,
      category: 'BOOK RATING',
      coverId,
      coverUrl: buildOpenLibraryCoverUrl(coverId, 'M'),
      coverUrlLarge: buildOpenLibraryCoverUrl(coverId, 'L'),
    });
  }
  return out;
}

export function normalizeDbTaskToBook(task: any, index: number, defaultCommission: number): BookCatalogItem {
  const titleStr = String(task?.title || 'Featured Book');
  const matchedSeed = SEED_BY_TITLE.get(titleStr.trim().toLowerCase());
  const h = hashInt(index + titleStr.length * 17);
  const explicitCover = String(task?.coverUrl || task?.imageUrl || '').trim();
  const coverId = matchedSeed?.coverId || (Number(task?.coverId) || undefined);

  return {
    id: String(task.id || `book-db-${index}`),
    baseTaskId: String(task.baseTaskId || task.id || `book-db-${index}`),
    title: titleStr,
    author: String(task.author || matchedSeed?.author || 'Curated Edition'),
    genre: String(task.genre || matchedSeed?.genre || task.category || 'Book Rating').replace('VIDEO WATCH', 'Book Rating'),
    year: Number(task.year) || matchedSeed?.year || 2025,
    pages: Number(task.pages) || matchedSeed?.pages || 248,
    synopsis: String(
      task.synopsis ||
        matchedSeed?.synopsis ||
        'Select your star rating and feedback tag below to claim your reward.'
    ),
    palette: matchedSeed?.palette || PALETTE_KEYS[h % PALETTE_KEYS.length],
    layout: matchedSeed?.layout || LAYOUT_STYLES[h % LAYOUT_STYLES.length],
    iconIndex: h % BOOK_ICONS.length,
    commission: Number(task.commission) || defaultCommission,
    category: 'BOOK RATING',
    coverId,
    coverUrl: explicitCover || (coverId ? buildOpenLibraryCoverUrl(coverId, 'M') : undefined),
    coverUrlLarge: explicitCover || (coverId ? buildOpenLibraryCoverUrl(coverId, 'L') : undefined),
  };
}

interface BookCoverArtProps {
  book: BookCatalogItem;
  size?: 'grid' | 'featured';
  className?: string;
}

export const BookCoverArt: React.FC<BookCoverArtProps> = ({ book, size = 'grid', className = '' }) => {
  const isFeatured = size === 'featured';
  const targetUrl = isFeatured
    ? (book.coverUrlLarge || book.coverUrl || '')
    : (book.coverUrl || book.coverUrlLarge || '');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [targetUrl]);

  const pal = PALETTES[book.palette] || PALETTES.navy;
  const Icon = BOOK_ICONS[book.iconIndex % BOOK_ICONS.length];

  if (targetUrl && !imgFailed) {
    return (
      <div
        className={cn(
          'relative overflow-hidden select-none aspect-[2/3] bg-slate-900',
          isFeatured ? 'rounded-r-xl rounded-l-sm shadow-2xl border border-white/15' : 'w-full',
          className
        )}
      >
        <img
          src={targetUrl}
          alt={book.title}
          loading={isFeatured ? 'eager' : 'lazy'}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover object-center"
        />
        {/* Subtle physical book spine shadow */}
        <div className="absolute inset-y-0 left-0 w-[6%] bg-gradient-to-r from-black/35 to-transparent pointer-events-none" />
      </div>
    );
  }

  // Offline / fallback hardcover jacket
  return (
    <div
      className={cn(
        'relative overflow-hidden select-none flex flex-col justify-between aspect-[2/3]',
        pal.bg,
        isFeatured ? 'rounded-r-xl rounded-l-sm shadow-2xl border border-white/15' : 'w-full',
        className
      )}
    >
      <div className="absolute inset-y-0 left-0 w-[10%] bg-gradient-to-r from-black/45 via-black/15 to-transparent pointer-events-none z-10" />
      <div className="absolute inset-y-0 left-[7%] w-[2px] bg-white/15 pointer-events-none z-10" />
      <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/[0.06] to-white/[0.12] pointer-events-none" />

      <div className={cn('relative z-10 flex items-center justify-between gap-1', isFeatured ? 'p-4 pl-5 pb-0' : 'p-2 pl-2.5 pb-0')}>
        <span className={cn('uppercase font-black tracking-[0.14em] truncate', pal.accent, isFeatured ? 'text-[8px]' : 'text-[6px]')}>
          {book.genre}
        </span>
      </div>

      <div className={cn('relative z-10 flex flex-col items-center text-center my-auto', isFeatured ? 'px-5 pl-6 gap-2.5' : 'px-2 pl-2.5 gap-1')}>
        <div className={cn('rounded-full border flex items-center justify-center', pal.emblem, isFeatured ? 'w-9 h-9' : 'w-5 h-5')}>
          <Icon size={isFeatured ? 16 : 9} />
        </div>
        <h3 className={cn('font-serif font-bold tracking-tight leading-[1.12] line-clamp-3', pal.text, isFeatured ? 'text-[15px] drop-shadow-sm' : 'text-[9.5px]')}>
          {book.title}
        </h3>
        <div className={cn('h-px bg-current opacity-30', pal.accent, isFeatured ? 'w-8' : 'w-4')} />
      </div>

      <div className={cn('relative z-10 text-center', isFeatured ? 'px-4 pl-5 pb-4' : 'px-1.5 pl-2.5 pb-1.5')}>
        <p className={cn('font-medium tracking-wide truncate', pal.sub, isFeatured ? 'text-[9.5px]' : 'text-[6.5px]')}>
          {book.author}
        </p>
      </div>
    </div>
  );
};
