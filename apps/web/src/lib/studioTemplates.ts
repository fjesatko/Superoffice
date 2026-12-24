import * as fabric from 'fabric';

export interface StudioTemplateDef {
  id: string;
  name: string;
  category: string;
  width: number;
  height: number;
  bg: string;
  previewColor: string;
  build: (canvas: fabric.Canvas) => void;
}

export const STUDIO_TEMPLATES: StudioTemplateDef[] = [
  {
    id: 'corp-banner',
    name: 'Firemní banner',
    category: 'Banner · 1280×720',
    width: 1280,
    height: 720,
    bg: '#0f172a',
    previewColor: 'from-slate-900 to-blue-900',
    build(canvas) {
      canvas.add(
        new fabric.Rect({ left: 0, top: 0, width: 22, height: 720, fill: '#2563eb' }),
        new fabric.Circle({ left: 920, top: -120, radius: 340, fill: 'rgba(37,99,235,0.22)' }),
        new fabric.Rect({ left: 90, top: 120, width: 220, height: 44, rx: 22, ry: 22, fill: '#2563eb' }),
        new fabric.IText('SPOLEHLIVÝ PARTNER', {
          left: 112,
          top: 133,
          fontSize: 15,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
        }),
        new fabric.IText('Profesionální služby\npro vaši firmu', {
          left: 90,
          top: 220,
          fontSize: 70,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
          lineHeight: 1.1,
        }),
        new fabric.IText('Revize · Servis · Technická podpora po celé ČR', {
          left: 90,
          top: 430,
          fontSize: 28,
          fontFamily: 'system-ui, sans-serif',
          fill: '#94a3b8',
        }),
        new fabric.Rect({ left: 90, top: 520, width: 290, height: 64, rx: 12, ry: 12, fill: '#ffffff' }),
        new fabric.IText('www.vasedomena.cz', {
          left: 126,
          top: 538,
          fontSize: 24,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#0f172a',
        })
      );
    },
  },
  {
    id: 'flyer-a4',
    name: 'Akční leták A4',
    category: 'Tisk · 794×1123',
    width: 794,
    height: 1123,
    bg: '#ffffff',
    previewColor: 'from-blue-600 to-indigo-700',
    build(canvas) {
      canvas.add(
        new fabric.Rect({ left: 0, top: 0, width: 794, height: 340, fill: '#1d4ed8' }),
        new fabric.IText('SPECIÁLNÍ NABÍDKA', {
          left: 60,
          top: 64,
          fontSize: 22,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#93c5fd',
        }),
        new fabric.IText('Kompletní servis\na revize na klíč', {
          left: 60,
          top: 120,
          fontSize: 58,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
          lineHeight: 1.12,
        }),
        new fabric.Rect({ left: 60, top: 410, width: 674, height: 180, rx: 20, ry: 20, fill: '#eff6ff' }),
        new fabric.IText('Sleva 20 % pro nové zákazníky', {
          left: 100,
          top: 455,
          fontSize: 34,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#1e3a8a',
        }),
        new fabric.IText('Platí do konce měsíce · Rychlý výjezd do 48 hodin', {
          left: 100,
          top: 515,
          fontSize: 20,
          fontFamily: 'system-ui, sans-serif',
          fill: '#334155',
        }),
        new fabric.IText('✓ Certifikovaní technici\n✓ Kompletní dokumentace v PDF\n✓ Garance termínu a ceny', {
          left: 60,
          top: 650,
          fontSize: 26,
          fontFamily: 'system-ui, sans-serif',
          fill: '#0f172a',
          lineHeight: 1.8,
        }),
        new fabric.Rect({ left: 0, top: 960, width: 794, height: 163, fill: '#0f172a' }),
        new fabric.IText('Kontakt: info@firma.cz  |  +420 123 456 789', {
          left: 100,
          top: 1024,
          fontSize: 24,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
        })
      );
    },
  },
  {
    id: 'business-card',
    name: 'Firemní vizitka',
    category: 'Vizitka · 1050×600',
    width: 1050,
    height: 600,
    bg: '#1e293b',
    previewColor: 'from-slate-800 to-slate-950',
    build(canvas) {
      canvas.add(
        new fabric.Rect({ left: 0, top: 0, width: 1050, height: 18, fill: '#3b82f6' }),
        new fabric.Rect({ left: 72, top: 90, width: 68, height: 68, rx: 14, ry: 14, fill: '#2563eb' }),
        new fabric.IText('SO', {
          left: 88,
          top: 108,
          fontSize: 28,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
        }),
        new fabric.IText('Jan Novák', {
          left: 72,
          top: 230,
          fontSize: 56,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
        }),
        new fabric.IText('Technický ředitel · SuperOffice s.r.o.', {
          left: 72,
          top: 305,
          fontSize: 24,
          fontFamily: 'system-ui, sans-serif',
          fill: '#60a5fa',
        }),
        new fabric.Rect({ left: 72, top: 375, width: 140, height: 4, fill: '#3b82f6' }),
        new fabric.IText('+420 123 456 789\njan.novak@firma.cz\nwww.firma.cz', {
          left: 72,
          top: 410,
          fontSize: 22,
          fontFamily: 'system-ui, sans-serif',
          fill: '#cbd5e1',
          lineHeight: 1.5,
        })
      );
    },
  },
  {
    id: 'social-post',
    name: 'Příspěvek na sítě',
    category: 'Square · 1080×1080',
    width: 1080,
    height: 1080,
    bg: '#f8fafc',
    previewColor: 'from-emerald-500 to-teal-700',
    build(canvas) {
      canvas.add(
        new fabric.Rect({ left: 60, top: 60, width: 960, height: 960, rx: 40, ry: 40, fill: '#0f172a' }),
        new fabric.Circle({ left: 680, top: 620, radius: 260, fill: 'rgba(16,185,129,0.22)' }),
        new fabric.Rect({ left: 130, top: 150, width: 190, height: 46, rx: 23, ry: 23, fill: '#10b981' }),
        new fabric.IText('NOVINKA', {
          left: 175,
          top: 162,
          fontSize: 18,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
        }),
        new fabric.IText('Představujeme\nmoderní řešení\npro váš tým', {
          left: 130,
          top: 260,
          fontSize: 78,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
          lineHeight: 1.12,
        }),
        new fabric.IText('Rychleji · Jednodušeji · Bezpečněji', {
          left: 130,
          top: 620,
          fontSize: 30,
          fontFamily: 'system-ui, sans-serif',
          fill: '#94a3b8',
        }),
        new fabric.Rect({ left: 130, top: 760, width: 320, height: 74, rx: 14, ry: 14, fill: '#10b981' }),
        new fabric.IText('Zjistit více →', {
          left: 192,
          top: 780,
          fontSize: 28,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
        })
      );
    },
  },
  {
    id: 'announcement',
    name: 'Pozvánka / Oznámení',
    category: 'Square · 1080×1080',
    width: 1080,
    height: 1080,
    bg: '#ffffff',
    previewColor: 'from-amber-400 to-orange-600',
    build(canvas) {
      canvas.add(
        new fabric.Rect({ left: 48, top: 48, width: 984, height: 984, fill: 'transparent', stroke: '#d97706', strokeWidth: 8 }),
        new fabric.IText('POZVÁNKA', {
          left: 380,
          top: 190,
          fontSize: 28,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#d97706',
        }),
        new fabric.IText('Setkání zákazníků\n& prezentace novinek', {
          left: 170,
          top: 300,
          fontSize: 64,
          fontWeight: 'bold',
          fontFamily: 'Georgia, serif',
          fill: '#0f172a',
          textAlign: 'center',
          lineHeight: 1.2,
        }),
        new fabric.Rect({ left: 420, top: 530, width: 240, height: 5, fill: '#d97706' }),
        new fabric.IText('15. června 2026 od 10:00\nKonferenční sál · Praha', {
          left: 310,
          top: 600,
          fontSize: 32,
          fontFamily: 'system-ui, sans-serif',
          fill: '#334155',
          textAlign: 'center',
          lineHeight: 1.5,
        }),
        new fabric.IText('Potvrďte účast na info@firma.cz', {
          left: 320,
          top: 820,
          fontSize: 24,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#d97706',
        })
      );
    },
  },
  {
    id: 'story-vertical',
    name: 'Story / Mobilní banner',
    category: 'Story · 1080×1920',
    width: 1080,
    height: 1920,
    bg: '#1e1b4b',
    previewColor: 'from-indigo-900 to-purple-700',
    build(canvas) {
      canvas.add(
        new fabric.Circle({ left: 140, top: 240, radius: 400, fill: 'rgba(139,92,246,0.28)' }),
        new fabric.IText('AKCE TÝDNE', {
          left: 110,
          top: 300,
          fontSize: 32,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#c4b5fd',
        }),
        new fabric.IText('Rychlý a\nspolehlivý\nservis', {
          left: 110,
          top: 430,
          fontSize: 120,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
          lineHeight: 1.05,
        }),
        new fabric.IText('Objednejte ještě dnes\na získejte konzultaci zdarma.', {
          left: 110,
          top: 980,
          fontSize: 40,
          fontFamily: 'system-ui, sans-serif',
          fill: '#e2e8f0',
          lineHeight: 1.4,
        }),
        new fabric.Rect({ left: 110, top: 1460, width: 860, height: 110, rx: 55, ry: 55, fill: '#ffffff' }),
        new fabric.IText('www.vasedomena.cz', {
          left: 330,
          top: 1492,
          fontSize: 40,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#1e1b4b',
        })
      );
    },
  },
];
