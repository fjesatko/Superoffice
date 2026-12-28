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
  {
    id: 'poster-a3',
    name: 'Plakát A3',
    category: 'A3 na výšku · 1123×1587',
    width: 1123,
    height: 1587,
    bg: '#0f172a',
    previewColor: 'from-violet-700 to-indigo-900',
    build(canvas) {
      canvas.add(
        new fabric.Rect({ left: 0, top: 0, width: 1123, height: 18, fill: '#8b5cf6' }),
        new fabric.Circle({ left: 680, top: -200, radius: 480, fill: 'rgba(139,92,246,0.2)' }),
        new fabric.Circle({ left: -240, top: 980, radius: 420, fill: 'rgba(14,165,233,0.16)' }),
        new fabric.IText('AKCE ROKU 2026', {
          left: 90,
          top: 120,
          fontSize: 28,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#a78bfa',
        }),
        new fabric.IText('Velký titulek\nvašeho plakátu', {
          left: 90,
          top: 210,
          fontSize: 98,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
          lineHeight: 1.08,
        }),
        new fabric.Rect({ left: 90, top: 520, width: 943, height: 4, fill: '#334155' }),
        new fabric.IText('Stručný podtitul nebo klíčové informace\no akci, produktu či firemním setkání.', {
          left: 90,
          top: 580,
          fontSize: 38,
          fontFamily: 'system-ui, sans-serif',
          fill: '#cbd5e1',
          lineHeight: 1.4,
        }),
        new fabric.Rect({ left: 90, top: 820, width: 943, height: 340, rx: 28, ry: 28, fill: 'rgba(255,255,255,0.06)', stroke: 'rgba(255,255,255,0.15)', strokeWidth: 2 }),
        new fabric.IText('📅  Datum: 15. listopadu 2026\n🕒  Čas: 10:00 – 18:00\n📍  Místo: Hlavní sál, Praha', {
          left: 150,
          top: 890,
          fontSize: 40,
          fontFamily: 'system-ui, sans-serif',
          fill: '#f8fafc',
          lineHeight: 1.8,
        }),
        new fabric.Rect({ left: 90, top: 1290, width: 460, height: 96, rx: 48, ry: 48, fill: '#8b5cf6' }),
        new fabric.IText('Více na webu →', {
          left: 165,
          top: 1318,
          fontSize: 36,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
        }),
        new fabric.IText('info@firma.cz  ·  +420 123 456 789', {
          left: 90,
          top: 1465,
          fontSize: 28,
          fontFamily: 'system-ui, sans-serif',
          fill: '#94a3b8',
        })
      );
    },
  },
  {
    id: 'board-a3-land',
    name: 'Infotabule A3',
    category: 'A3 na šířku · 1587×1123',
    width: 1587,
    height: 1123,
    bg: '#f8fafc',
    previewColor: 'from-sky-600 to-cyan-700',
    build(canvas) {
      canvas.add(
        new fabric.Rect({ left: 0, top: 0, width: 1587, height: 220, fill: '#0284c7' }),
        new fabric.IText('INFORMAČNÍ TABULE A3', {
          left: 80,
          top: 72,
          fontSize: 66,
          fontWeight: 'bold',
          fontFamily: 'system-ui, sans-serif',
          fill: '#ffffff',
        }),
        new fabric.Rect({ left: 80, top: 290, width: 440, height: 640, rx: 24, ry: 24, fill: '#ffffff', stroke: '#e2e8f0', strokeWidth: 2 }),
        new fabric.Rect({ left: 573, top: 290, width: 440, height: 640, rx: 24, ry: 24, fill: '#ffffff', stroke: '#e2e8f0', strokeWidth: 2 }),
        new fabric.Rect({ left: 1066, top: 290, width: 440, height: 640, rx: 24, ry: 24, fill: '#ffffff', stroke: '#e2e8f0', strokeWidth: 2 }),
        new fabric.IText('01  První bod', { left: 120, top: 350, fontSize: 36, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#0284c7' }),
        new fabric.IText('Zde napiš důležité\ninformace pro první\nsekci tabule.', { left: 120, top: 430, fontSize: 28, fontFamily: 'system-ui, sans-serif', fill: '#334155', lineHeight: 1.5 }),
        new fabric.IText('02  Druhý bod', { left: 613, top: 350, fontSize: 36, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#0284c7' }),
        new fabric.IText('Přidej postup, ceník\nnebo pokyny pro\nzákazníky a tým.', { left: 613, top: 430, fontSize: 28, fontFamily: 'system-ui, sans-serif', fill: '#334155', lineHeight: 1.5 }),
        new fabric.IText('03  Kontakty', { left: 1106, top: 350, fontSize: 36, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#0284c7' }),
        new fabric.IText('Telefon: +420 123 456\nE-mail: info@firma.cz\nWeb: www.firma.cz', { left: 1106, top: 430, fontSize: 28, fontFamily: 'system-ui, sans-serif', fill: '#334155', lineHeight: 1.6 }),
        new fabric.Rect({ left: 0, top: 1000, width: 1587, height: 123, fill: '#0f172a' }),
        new fabric.IText('Vaše firma s.r.o.  ·  Aktualizováno 2026', { left: 80, top: 1044, fontSize: 28, fontFamily: 'system-ui, sans-serif', fill: '#cbd5e1' })
      );
    },
  },
  {
    id: 'proposal-a4',
    name: 'Nabídka / Dokument A4',
    category: 'A4 na výšku · 794×1123',
    width: 794,
    height: 1123,
    bg: '#ffffff',
    previewColor: 'from-slate-800 to-slate-600',
    build(canvas) {
      canvas.add(
        new fabric.Rect({ left: 0, top: 0, width: 794, height: 14, fill: '#2563eb' }),
        new fabric.IText('VAŠE FIRMA s.r.o.', { left: 60, top: 64, fontSize: 28, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#0f172a' }),
        new fabric.IText('NABÍDKA #2026-001', { left: 530, top: 70, fontSize: 18, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#2563eb' }),
        new fabric.Rect({ left: 60, top: 124, width: 674, height: 2, fill: '#e2e8f0' }),
        new fabric.IText('Cenová nabídka\nna míru', { left: 60, top: 168, fontSize: 52, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#0f172a', lineHeight: 1.15 }),
        new fabric.IText('Připraveno pro: Název zákazníka\nDatum: 28. 12. 2026', { left: 60, top: 325, fontSize: 20, fontFamily: 'system-ui, sans-serif', fill: '#64748b', lineHeight: 1.6 }),
        new fabric.Rect({ left: 60, top: 430, width: 674, height: 320, rx: 16, ry: 16, fill: '#f8fafc', stroke: '#e2e8f0', strokeWidth: 2 }),
        new fabric.IText('Položka                                      Cena', { left: 96, top: 465, fontSize: 22, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#0f172a' }),
        new fabric.Rect({ left: 96, top: 506, width: 602, height: 1, fill: '#cbd5e1' }),
        new fabric.IText('1. Základní balíček                     12 500 Kč\n2. Instalace a zaškolení                  4 000 Kč\n3. Roční podpora                          6 000 Kč', { left: 96, top: 534, fontSize: 22, fontFamily: 'system-ui, sans-serif', fill: '#334155', lineHeight: 2 }),
        new fabric.Rect({ left: 60, top: 800, width: 674, height: 84, rx: 14, ry: 14, fill: '#eff6ff' }),
        new fabric.IText('Celkem bez DPH:  22 500 Kč', { left: 96, top: 826, fontSize: 28, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#1d4ed8' }),
        new fabric.IText('info@firma.cz  ·  +420 123 456 789  ·  IČO: 12345678', { left: 60, top: 1045, fontSize: 16, fontFamily: 'system-ui, sans-serif', fill: '#94a3b8' })
      );
    },
  },
  {
    id: 'cert-a4-land',
    name: 'Certifikát A4',
    category: 'A4 na šířku · 1123×794',
    width: 1123,
    height: 794,
    bg: '#fffbeb',
    previewColor: 'from-amber-600 to-yellow-700',
    build(canvas) {
      canvas.add(
        new fabric.Rect({ left: 28, top: 28, width: 1067, height: 738, fill: 'transparent', stroke: '#b45309', strokeWidth: 4 }),
        new fabric.Rect({ left: 42, top: 42, width: 1039, height: 710, fill: 'transparent', stroke: '#d97706', strokeWidth: 1.5 }),
        new fabric.IText('CERTIFIKÁT O ABSOLVOVÁNÍ', { left: 270, top: 120, fontSize: 38, fontWeight: 'bold', fontFamily: 'Georgia, serif', fill: '#92400e' }),
        new fabric.IText('Tento certifikát se uděluje', { left: 405, top: 230, fontSize: 24, fontFamily: 'Georgia, serif', fill: '#78350f' }),
        new fabric.IText('Jméno a Příjmení', { left: 325, top: 300, fontSize: 64, fontWeight: 'bold', fontFamily: 'Georgia, serif', fill: '#0f172a' }),
        new fabric.Rect({ left: 290, top: 388, width: 543, height: 2, fill: '#d97706' }),
        new fabric.IText('za úspěšné dokončení školení v roce 2026', { left: 320, top: 430, fontSize: 24, fontFamily: 'Georgia, serif', fill: '#475569' }),
        new fabric.Rect({ left: 160, top: 610, width: 260, height: 2, fill: '#94a3b8' }),
        new fabric.IText('Datum', { left: 255, top: 626, fontSize: 18, fontFamily: 'Georgia, serif', fill: '#64748b' }),
        new fabric.Rect({ left: 700, top: 610, width: 260, height: 2, fill: '#94a3b8' }),
        new fabric.IText('Podpis školitele', { left: 760, top: 626, fontSize: 18, fontFamily: 'Georgia, serif', fill: '#64748b' })
      );
    },
  },
  {
    id: 'flyer-a5',
    name: 'Leták / Pozvánka A5',
    category: 'A5 na výšku · 559×794',
    width: 559,
    height: 794,
    bg: '#ffffff',
    previewColor: 'from-emerald-600 to-teal-700',
    build(canvas) {
      canvas.add(
        new fabric.Rect({ left: 0, top: 0, width: 559, height: 250, fill: '#059669' }),
        new fabric.IText('POZVÁNKA', { left: 44, top: 52, fontSize: 20, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#a7f3d0' }),
        new fabric.IText('Den otevřených\ndveří', { left: 44, top: 94, fontSize: 48, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#ffffff', lineHeight: 1.1 }),
        new fabric.IText('Přijďte se podívat na novinky\na setkat se s naším týmem.', { left: 44, top: 300, fontSize: 24, fontFamily: 'system-ui, sans-serif', fill: '#334155', lineHeight: 1.4 }),
        new fabric.Rect({ left: 44, top: 430, width: 471, height: 180, rx: 18, ry: 18, fill: '#ecfdf5' }),
        new fabric.IText('📅  Sobota 20. 6. 2026\n🕒  9:00 – 16:00\n📍  Firemní areál', { left: 76, top: 468, fontSize: 24, fontFamily: 'system-ui, sans-serif', fill: '#065f46', lineHeight: 1.65 }),
        new fabric.IText('www.vasedomena.cz', { left: 162, top: 710, fontSize: 22, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#059669' })
      );
    },
  },
  {
    id: 'voucher-a5-land',
    name: 'Dárkový poukaz A5',
    category: 'A5 na šířku · 794×559',
    width: 794,
    height: 559,
    bg: '#1e1b4b',
    previewColor: 'from-indigo-900 to-purple-800',
    build(canvas) {
      canvas.add(
        new fabric.Rect({ left: 20, top: 20, width: 754, height: 519, rx: 24, ry: 24, fill: 'transparent', stroke: '#a5b4fc', strokeWidth: 2, strokeDashArray: [10, 8] }),
        new fabric.IText('DÁRKOVÝ POUKAZ', { left: 245, top: 82, fontSize: 32, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#c7d2fe' }),
        new fabric.IText('1 500 Kč', { left: 225, top: 180, fontSize: 96, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#ffffff' }),
        new fabric.IText('Na veškeré služby a produkty', { left: 225, top: 320, fontSize: 26, fontFamily: 'system-ui, sans-serif', fill: '#a5b4fc' }),
        new fabric.Rect({ left: 220, top: 410, width: 354, height: 58, rx: 29, ry: 29, fill: '#ffffff' }),
        new fabric.IText('Kód: DARKOVY-2026', { left: 278, top: 426, fontSize: 24, fontWeight: 'bold', fontFamily: 'system-ui, sans-serif', fill: '#1e1b4b' })
      );
    },
  },
];
