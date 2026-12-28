'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import * as fabric from 'fabric';
import type { FileItem } from '@superoffice/shared';
import { AppShell } from '@/components/AppShell';
import { API_URL, apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { STUDIO_TEMPLATES, type StudioTemplateDef } from '@/lib/studioTemplates';
import { STOCK_CATEGORIES, STOCK_PHOTOS, type StockCategory } from '@/lib/stockPhotos';
import {
  Type,
  Square,
  Circle,
  Triangle,
  Minus,
  ImagePlus,
  FolderOpen,
  Trash2,
  Copy,
  ArrowUp,
  ArrowDown,
  Download,
  HardDrive,
  Save,
  Undo2,
  Redo2,
  Bold,
  Italic,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Layers,
  CheckCircle2,
  AlertCircle,
  FilePlus2,
  X,
  Wand2,
  Sparkles,
  AlignHorizontalJustifyCenter,
  Maximize2,
  RotateCcw,
  Loader2,
  Combine,
  LayoutGrid,
  FlipHorizontal2,
  FlipVertical2,
  RotateCw,
  CircleDot,
  SquareRoundCorner,
  SunMedium,
  LayoutTemplate,
  Image as ImageIcon,
  Plus,
  MousePointer2,
  Brush,
  Crop,
  Eraser,
  Check,
  Printer,
} from 'lucide-react';

interface Preset {
  id: string;
  label: string;
  width: number;
  height: number;
  bg: string;
}

const PRESETS: Preset[] = [
  { id: 'a4-p', label: 'A4 na výšku (210×297 mm)', width: 794, height: 1123, bg: '#ffffff' },
  { id: 'a4-l', label: 'A4 na šířku (297×210 mm)', width: 1123, height: 794, bg: '#ffffff' },
  { id: 'a3-p', label: 'A3 na výšku (297×420 mm)', width: 1123, height: 1587, bg: '#ffffff' },
  { id: 'a3-l', label: 'A3 na šířku (420×297 mm)', width: 1587, height: 1123, bg: '#ffffff' },
  { id: 'a5-p', label: 'A5 na výšku (148×210 mm)', width: 559, height: 794, bg: '#ffffff' },
  { id: 'a5-l', label: 'A5 na šířku (210×148 mm)', width: 794, height: 559, bg: '#ffffff' },
  { id: 'banner', label: 'Prezentace / Slide (1280×720)', width: 1280, height: 720, bg: '#0f172a' },
  { id: 'square', label: 'Sociální sítě (1080×1080)', width: 1080, height: 1080, bg: '#ffffff' },
  { id: 'card', label: 'Vizitka (1050×600)', width: 1050, height: 600, bg: '#1e293b' },
  { id: 'story', label: 'Story (1080×1920)', width: 1080, height: 1920, bg: '#eff6ff' },
];

const SWATCHES = [
  '#0f172a',
  '#1e293b',
  '#334155',
  '#2563eb',
  '#4f46e5',
  '#0891b2',
  '#059669',
  '#d97706',
  '#dc2626',
  '#e2e8f0',
  '#f8fafc',
  '#ffffff',
];

const FONTS = [
  { label: 'Sans (systémový)', value: 'system-ui, sans-serif' },
  { label: 'Arial / Helvetica', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Georgia (patkový)', value: 'Georgia, serif' },
  { label: 'Courier (neproporční)', value: '"Courier New", monospace' },
];

interface LayerInfo {
  index: number;
  label: string;
  kind: string;
  active: boolean;
}

export default function DesignStudioPage() {
  const { t } = useI18n();
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const fabricRef = useRef<fabric.Canvas | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nasOpenDialogRef = useRef<HTMLDialogElement>(null);
  const nasImgDialogRef = useRef<HTMLDialogElement>(null);
  const exportDialogRef = useRef<HTMLDialogElement>(null);
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg' | 'webp' | 'svg' | 'print'>('png');
  const [exportScale, setExportScale] = useState<1 | 2 | 3>(2);
  const [exportQuality, setExportQuality] = useState(0.92);
  const [exportTransparent, setExportTransparent] = useState(false);
  const [printScope, setPrintScope] = useState<'current' | 'all'>('all');
  const [printCropMarks, setPrintCropMarks] = useState(false);

  const historyRef = useRef<string[]>([]);
  const historyIdxRef = useRef<number>(-1);
  const restoringRef = useRef(false);

  const [title, setTitle] = useState('Firemní grafika');
  const [preset, setPreset] = useState<Preset>(PRESETS[0]);
  const [bgColor, setBgColor] = useState(PRESETS[0].bg);
  const [zoom, setZoom] = useState(0.6);
  const [leftTab, setLeftTab] = useState<'templates' | 'elements' | 'photos' | 'magic' | 'style' | 'layers'>('templates');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [stockCategory, setStockCategory] = useState<StockCategory>('all');
  const [stockQuery, setStockQuery] = useState('');
  const [stockAccounts, setStockAccounts] = useState<
    Array<{ id: string; name: string; provider: string; portalUrl: string; enabled: boolean; hasApiKey: boolean }>
  >([]);
  const [stockApiResults, setStockApiResults] = useState<Array<{ id: string; title: string; thumb: string; url: string }>>([]);
  const [stockSearchBusy, setStockSearchBusy] = useState(false);

  useEffect(() => {
    apiFetch<{ accounts: Array<{ id: string; name: string; provider: string; portalUrl: string; enabled: boolean; hasApiKey: boolean }> }>(
      '/settings/stock-accounts'
    )
      .then((r) => setStockAccounts(r.accounts.filter((a) => a.enabled)))
      .catch(() => undefined);
  }, []);

  async function searchConnectedStock(accountId: string) {
    const q = stockQuery.trim();
    if (!q) return;
    setStockSearchBusy(true);
    try {
      const res = await apiFetch<{ photos: Array<{ id: string; title: string; thumb: string; url: string }> }>(
        `/stock/search?accountId=${encodeURIComponent(accountId)}&q=${encodeURIComponent(q)}`
      );
      setStockApiResults(res.photos);
      if (res.photos.length === 0) {
        setStatus({ kind: 'err', text: 'Fotobanka pro tento dotaz nenašla žádné obrázky.' });
      }
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Vyhledávání ve fotobance selhalo.' });
    } finally {
      setStockSearchBusy(false);
    }
  }
  const [wandTolerance, setWandTolerance] = useState(45);
  const [wandTargetColor, setWandTargetColor] = useState('#ffffff');
  const [toolMode, setToolMode] = useState<'select' | 'draw' | 'crop'>('select');
  const [brushColor, setBrushColor] = useState('#2563eb');
  const [brushSize, setBrushSize] = useState(8);
  const [cropAspect, setCropAspect] = useState<'free' | '1:1' | '4:3' | '16:9'>('free');
  const cropRectRef = useRef<fabric.Rect | null>(null);
  const cropTargetRef = useRef<fabric.FabricImage | null>(null);
  const [bgEraseBusy, setBgEraseBusy] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiGenPrompt, setAiGenPrompt] = useState('');
  const [aiGenBusy, setAiGenBusy] = useState(false);
  const [aiPromptBusy, setAiPromptBusy] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<{ kind: 'working' | 'ok' | 'err'; text: string } | null>(null);
  const [imgBrightness, setImgBrightness] = useState(0);
  const [imgContrast, setImgContrast] = useState(0);
  const [imgSaturation, setImgSaturation] = useState(0);
  const [pages, setPages] = useState<Array<{ id: string; name: string; json: string | null; width: number; height: number; bg: string }>>([
    { id: 'page-1', name: 'Stránka 1', json: null, width: PRESETS[0].width, height: PRESETS[0].height, bg: PRESETS[0].bg },
  ]);
  const [activePageId, setActivePageId] = useState('page-1');

  const [selectedColor, setSelectedColor] = useState('#2563eb');
  const [selectedOpacity, setSelectedOpacity] = useState(1);
  const [selectedBlendMode, setSelectedBlendMode] = useState<string>('source-over');
  const [shadowBlur, setShadowBlur] = useState(24);
  const [shadowOffsetX, setShadowOffsetX] = useState(0);
  const [shadowOffsetY, setShadowOffsetY] = useState(12);
  const [shadowColor, setShadowColor] = useState('#0f172a');
  const [shadowEnabled, setShadowEnabled] = useState(false);
  const [selectedFont, setSelectedFont] = useState(FONTS[0].value);
  const [selectedFontSize, setSelectedFontSize] = useState(48);
  const [hasSelection, setHasSelection] = useState(false);
  const [isTextSelected, setIsTextSelected] = useState(false);
  const [isImageSelected, setIsImageSelected] = useState(false);
  const [layers, setLayers] = useState<LayerInfo[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const [nasFiles, setNasFiles] = useState<FileItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string; fileId?: string } | null>(null);

  const syncLayers = useCallback((canvas: fabric.Canvas) => {
    const active = canvas.getActiveObject();
    const objs = canvas.getObjects();
    const mapped: LayerInfo[] = objs
      .map((obj, index) => {
        let label = 'Objekt';
        if (obj instanceof fabric.IText || obj instanceof fabric.Textbox) {
          label = (obj.text || 'Text').replace(/\n/g, ' ').slice(0, 22);
        } else if (obj instanceof fabric.FabricImage) label = 'Obrázek';
        else if (obj instanceof fabric.Circle) label = 'Kruh';
        else if (obj instanceof fabric.Triangle) label = 'Trojúhelník';
        else if (obj instanceof fabric.Rect) label = obj.height && obj.height <= 8 ? 'Čára' : 'Obdélník';
        return { index, label, kind: obj.type, active: obj === active };
      })
      .reverse();
    setLayers(mapped);
  }, []);

  const pushHistory = useCallback((canvas: fabric.Canvas) => {
    if (restoringRef.current) return;
    const json = JSON.stringify(canvas.toJSON());
    const next = historyRef.current.slice(0, historyIdxRef.current + 1);
    next.push(json);
    if (next.length > 30) next.shift();
    historyRef.current = next;
    historyIdxRef.current = next.length - 1;
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(false);
  }, []);

  useEffect(() => {
    if (!canvasEl) return;
    const canvas = new fabric.Canvas(canvasEl, {
      width: preset.width,
      height: preset.height,
      backgroundColor: preset.bg,
      preserveObjectStacking: true,
    });
    fabricRef.current = canvas;

    // Clean offline starter template
    const accent = new fabric.Rect({
      left: 0,
      top: 0,
      width: 24,
      height: 720,
      fill: '#2563eb',
    });
    const badge = new fabric.Rect({
      left: 90,
      top: 110,
      width: 230,
      height: 46,
      rx: 23,
      ry: 23,
      fill: '#2563eb',
    });
    const badgeText = new fabric.IText('SUPEROFFICE STUDIO', {
      left: 116,
      top: 124,
      fontSize: 16,
      fontWeight: 'bold',
      fontFamily: 'system-ui, sans-serif',
      fill: '#ffffff',
    });
    const heading = new fabric.IText('Offline grafický editor\npřímo napojený na NAS', {
      left: 90,
      top: 230,
      fontSize: 66,
      fontWeight: 'bold',
      fontFamily: 'system-ui, sans-serif',
      fill: '#ffffff',
      lineHeight: 1.12,
    });
    const sub = new fabric.IText('100 % bez internetu · Ukládá editovatelné projekty i PNG/SVG', {
      left: 90,
      top: 430,
      fontSize: 26,
      fontFamily: 'system-ui, sans-serif',
      fill: '#94a3b8',
    });
    canvas.add(accent, badge, badgeText, heading, sub);
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);

    const syncSelection = () => {
      const active = canvas.getActiveObject();
      setHasSelection(Boolean(active));
      const isTxt = active instanceof fabric.IText || active instanceof fabric.Textbox;
      const isImg = active instanceof fabric.FabricImage;
      setIsTextSelected(isTxt);
      setIsImageSelected(isImg);
      if (isImg) setLeftTab('magic');
      if (active) {
        if (typeof active.fill === 'string') setSelectedColor(active.fill);
        setSelectedOpacity(active.opacity ?? 1);
        if (isTxt) {
          setSelectedFont(active.fontFamily || FONTS[0].value);
          setSelectedFontSize(active.fontSize || 32);
        }
      }
      syncLayers(canvas);
    };

    const onModified = () => {
      syncLayers(canvas);
      pushHistory(canvas);
    };

    canvas.on('selection:created', syncSelection);
    canvas.on('selection:updated', syncSelection);
    canvas.on('selection:cleared', syncSelection);
    canvas.on('object:modified', onModified);

    // Auto-open image or .studio.json passed from /files via ?fileId=...
    const params = new URLSearchParams(window.location.search);
    const openFileId = params.get('fileId');
    const openFileName = params.get('name') || 'Soubor z NAS';
    if (openFileId) {
      (async () => {
        try {
          const res = await fetch(`${API_URL}/files/${openFileId}/download`, { credentials: 'include' });
          if (!res.ok) throw new Error('Nelze stáhnout soubor z NAS.');
          if (openFileName.toLowerCase().endsWith('.json')) {
            const data = await res.json();
            if (data.width && data.height) {
              canvas.setDimensions({ width: data.width, height: data.height });
            }
            if (data.background) setBgColor(data.background);
            await canvas.loadFromJSON(data.canvas ?? data);
            canvas.renderAll();
            setTitle(openFileName.replace(/\.studio\.json$/i, '').replace(/\.json$/i, ''));
            syncLayers(canvas);
            pushHistory(canvas);
            setStatus({ kind: 'ok', text: `Projekt „${openFileName}“ otevřen z NAS.` });
          } else {
            const blob = await res.blob();
            const reader = new FileReader();
            reader.onload = async (ev) => {
              const dataUrl = ev.target?.result;
              if (typeof dataUrl !== 'string') return;
              canvas.clear();
              const img = await fabric.FabricImage.fromURL(dataUrl);
              const imgW = img.width || 1280;
              const imgH = img.height || 720;
              canvas.setDimensions({ width: imgW, height: imgH });
              canvas.backgroundColor = '#ffffff';
              setBgColor('#ffffff');
              img.set({ left: 0, top: 0 });
              canvas.add(img);
              canvas.setActiveObject(img);
              canvas.renderAll();
              const fit = Math.min(820 / imgW, 560 / imgH, 1);
              setZoom(Number(fit.toFixed(2)));
              setTitle(openFileName.replace(/\.[a-zA-Z0-9]+$/, ''));
              setLeftTab('magic');
              syncLayers(canvas);
              pushHistory(canvas);
              setStatus({ kind: 'ok', text: `Obrázek „${openFileName}“ otevřen v editoru.` });
            };
            reader.readAsDataURL(blob);
          }
        } catch (err) {
          setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Soubor z NAS nelze otevřít.' });
        }
      })();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const active = canvas.getActiveObject();
      if (active instanceof fabric.IText && active.isEditing) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && active) {
        canvas.remove(active);
        canvas.discardActiveObject();
        canvas.renderAll();
        syncLayers(canvas);
        pushHistory(canvas);
      }
    };
    window.addEventListener('keydown', onKeyDown);

  return () => {
      window.removeEventListener('keydown', onKeyDown);
      canvas.dispose();
      fabricRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasEl]);

  async function restoreHistory(idx: number) {
    const canvas = fabricRef.current;
    const raw = historyRef.current[idx];
    if (!canvas || !raw) return;
    restoringRef.current = true;
    await canvas.loadFromJSON(JSON.parse(raw));
    canvas.renderAll();
    historyIdxRef.current = idx;
    setCanUndo(idx > 0);
    setCanRedo(idx < historyRef.current.length - 1);
    syncLayers(canvas);
    restoringRef.current = false;
  }

  function applyPreset(next: Preset) {
    const canvas = fabricRef.current;
    if (!canvas) return;
    setPreset(next);
    setBgColor(next.bg);
    canvas.setDimensions({ width: next.width, height: next.height });
    canvas.backgroundColor = next.bg;
    canvas.renderAll();
    pushHistory(canvas);
    const fit = Math.min(760 / next.width, 560 / next.height, 0.85);
    setZoom(Number(fit.toFixed(2)));
  }

  function clearCanvas() {
    const canvas = fabricRef.current;
    if (!canvas || !confirm('Vyčistit celé plátno a začít znovu?')) return;
    canvas.clear();
    canvas.backgroundColor = bgColor;
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
  }

  function changeBg(color: string) {
    const canvas = fabricRef.current;
    if (!canvas) return;
    setBgColor(color);
    canvas.backgroundColor = color;
    canvas.renderAll();
    pushHistory(canvas);
  }

  function addText(variant: 'h1' | 'h2' | 'body') {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const isLight = ['#ffffff', '#f8fafc', '#e2e8f0', '#eff6ff'].includes(bgColor.toLowerCase());
    const t = new fabric.IText(
      variant === 'h1' ? 'Hlavní nadpis' : variant === 'h2' ? 'Podnadpis sekce' : 'Dvojklikem upravíš text…',
      {
        left: 120,
        top: 120,
        fontSize: variant === 'h1' ? 64 : variant === 'h2' ? 38 : 24,
        fontWeight: variant === 'h1' ? 'bold' : variant === 'h2' ? '600' : 'normal',
        fontFamily: selectedFont,
        fill: isLight ? '#0f172a' : '#f8fafc',
      }
    );
    canvas.add(t);
    canvas.setActiveObject(t);
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
  }

  function addShape(kind: 'rect' | 'rounded' | 'circle' | 'triangle' | 'line') {
    const canvas = fabricRef.current;
    if (!canvas) return;
    let obj: fabric.FabricObject;
    if (kind === 'rect') obj = new fabric.Rect({ left: 160, top: 160, width: 240, height: 150, fill: selectedColor });
    else if (kind === 'rounded') obj = new fabric.Rect({ left: 160, top: 160, width: 260, height: 160, rx: 24, ry: 24, fill: selectedColor });
    else if (kind === 'circle') obj = new fabric.Circle({ left: 180, top: 160, radius: 90, fill: selectedColor });
    else if (kind === 'triangle') obj = new fabric.Triangle({ left: 180, top: 160, width: 180, height: 160, fill: selectedColor });
    else obj = new fabric.Rect({ left: 160, top: 220, width: 320, height: 6, fill: selectedColor });
    canvas.add(obj);
    canvas.setActiveObject(obj);
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
  }

  async function addImageFromDataUrl(dataUrl: string) {
    const canvas = fabricRef.current;
    if (!canvas) return;
    try {
      const isExternal = /^https?:\/\//i.test(dataUrl);
      const img = isExternal
        ? await fabric.FabricImage.fromURL(dataUrl, { crossOrigin: 'anonymous' })
        : await fabric.FabricImage.fromURL(dataUrl);
      const scale = Math.min((preset.width * 0.55) / (img.width || 1), (preset.height * 0.55) / (img.height || 1), 1);
      img.scale(scale);
      img.set({ left: 100, top: 100 });
      canvas.add(img);
      canvas.setActiveObject(img);
      canvas.renderAll();
      syncLayers(canvas);
      pushHistory(canvas);
    } catch (err) {
      setStatus({
        kind: 'err',
        text: err instanceof Error ? `Obrázek nelze načíst: ${err.message}` : 'Obrázek nelze načíst.',
      });
    }
  }

  function handleLocalImage(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        addImageFromDataUrl(ev.target.result).catch(() => undefined);
      }
    };
    reader.readAsDataURL(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function openNasImagePicker() {
    const res = await apiFetch<{ files: FileItem[] }>('/files');
    setNasFiles(res.files.filter((f) => ['png', 'jpg', 'jpeg', 'webp', 'svg'].includes(f.extension.toLowerCase())));
    nasImgDialogRef.current?.showModal();
  }

  async function insertNasImage(file: FileItem) {
    const res = await fetch(`${API_URL}/files/${file.id}/download`, { credentials: 'include' });
    const blob = await res.blob();
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        addImageFromDataUrl(ev.target.result).catch(() => undefined);
      }
    };
    reader.readAsDataURL(blob);
    nasImgDialogRef.current?.close();
  }

  async function openNasProjectPicker() {
    const res = await apiFetch<{ files: FileItem[] }>('/files');
    setNasFiles(res.files.filter((f) => f.name.endsWith('.studio.json') || f.extension === 'json'));
    nasOpenDialogRef.current?.showModal();
  }

  async function loadNasProject(file: FileItem) {
    const canvas = fabricRef.current;
    if (!canvas) return;
    try {
      const res = await fetch(`${API_URL}/files/${file.id}/download`, { credentials: 'include' });
      const data = await res.json();
      if (data.width && data.height) {
        canvas.setDimensions({ width: data.width, height: data.height });
      }
      if (data.background) setBgColor(data.background);
      await canvas.loadFromJSON(data.canvas ?? data);
      canvas.renderAll();
      setTitle(file.name.replace(/\.studio\.json$/i, '').replace(/\.json$/i, ''));
      syncLayers(canvas);
      pushHistory(canvas);
      nasOpenDialogRef.current?.close();
      setStatus({ kind: 'ok', text: `Projekt „${file.name}“ byl načten z NAS.` });
    } catch {
      setStatus({ kind: 'err', text: 'Nepodařilo se načíst projekt z NAS.' });
    }
  }

  function updateSelected<T extends string | number>(prop: string, value: T) {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!canvas || !active) return;
    active.set(prop as keyof fabric.FabricObject, value);
    canvas.renderAll();
    pushHistory(canvas);
  }

  function toggleTextStyle(prop: 'bold' | 'italic') {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!canvas || !(active instanceof fabric.IText)) return;
    if (prop === 'bold') active.set('fontWeight', active.fontWeight === 'bold' ? 'normal' : 'bold');
    else active.set('fontStyle', active.fontStyle === 'italic' ? 'normal' : 'italic');
    canvas.renderAll();
    pushHistory(canvas);
  }

  function selectLayer(index: number) {
    const canvas = fabricRef.current;
    const obj = canvas?.getObjects()[index];
    if (!canvas || !obj) return;
    canvas.setActiveObject(obj);
    canvas.renderAll();
    syncLayers(canvas);
  }

  async function duplicateSelected() {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!canvas || !active) return;
    const cloned = await active.clone();
    cloned.set({ left: (active.left ?? 0) + 28, top: (active.top ?? 0) + 28 });
    canvas.add(cloned);
    canvas.setActiveObject(cloned);
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
  }

  function moveLayer(dir: 'up' | 'down') {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!canvas || !active) return;
    if (dir === 'up') canvas.bringObjectForward(active);
    else canvas.sendObjectBackwards(active);
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
  }

  function moveLayerByIndex(index: number, dir: 'up' | 'down' | 'front' | 'back') {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const objs = canvas.getObjects();
    const target = objs[index];
    if (!target) return;
    canvas.setActiveObject(target);
    if (dir === 'up') canvas.bringObjectForward(target);
    else if (dir === 'down') canvas.sendObjectBackwards(target);
    else if (dir === 'front') canvas.bringObjectToFront(target);
    else canvas.sendObjectToBack(target);
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
  }

  function deleteLayerByIndex(index: number) {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const target = canvas.getObjects()[index];
    if (!target) return;
    canvas.remove(target);
    canvas.discardActiveObject();
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
  }

  function applyBlendMode(mode: string) {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!canvas || !active) return;
    active.set({ globalCompositeOperation: mode as GlobalCompositeOperation });
    setSelectedBlendMode(mode);
    canvas.renderAll();
    pushHistory(canvas);
  }

  function deleteSelected() {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!canvas || !active) return;
    canvas.remove(active);
    canvas.discardActiveObject();
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
  }

  async function exportPngBlob(): Promise<Blob> {
    const canvas = fabricRef.current;
    if (!canvas) throw new Error('Plátno není připraveno.');
    canvas.discardActiveObject();
    canvas.renderAll();
    return fetch(canvas.toDataURL({ format: 'png', multiplier: 1 })).then((r) => r.blob());
  }

  async function handleDownloadPng() {
    const blob = await exportPngBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.trim() || 'navrh'}.png`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleDownloadSvg() {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const svg = canvas.toSVG();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.trim() || 'navrh'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function renderAllPagesForExport(multiplier: number): Promise<Array<{ name: string; width: number; height: number; dataUrl: string }>> {
    const canvas = fabricRef.current;
    if (!canvas) return [];
    canvas.discardActiveObject();
    canvas.renderAll();

    const currentSnapshot = JSON.stringify(canvas.toJSON());
    const targetPages =
      printScope === 'all'
        ? pages.map((p) =>
            p.id === activePageId
              ? { ...p, json: currentSnapshot, width: canvas.width || p.width, height: canvas.height || p.height, bg: bgColor }
              : p
          )
        : [
            {
              id: activePageId,
              name: pages.find((p) => p.id === activePageId)?.name ?? 'Stránka 1',
              json: currentSnapshot,
              width: canvas.width || preset.width,
              height: canvas.height || preset.height,
              bg: bgColor,
            },
          ];

    const results: Array<{ name: string; width: number; height: number; dataUrl: string }> = [];
    for (const p of targetPages) {
      const el = document.createElement('canvas');
      el.width = p.width;
      el.height = p.height;
      const tmp = new fabric.StaticCanvas(el, { width: p.width, height: p.height, backgroundColor: p.bg });
      if (p.json) {
        await tmp.loadFromJSON(JSON.parse(p.json));
      }
      tmp.backgroundColor = p.bg;
      tmp.renderAll();
      results.push({
        name: p.name,
        width: p.width,
        height: p.height,
        dataUrl: tmp.toDataURL({ format: 'png', multiplier }),
      });
      tmp.dispose();
    }
    return results;
  }

  async function executeAdvancedExport() {
    const canvas = fabricRef.current;
    if (!canvas) return;
    setBusy(true);
    try {
      const safeTitle = (title.trim() || 'navrh').replace(/[^\w\-áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ ]+/g, '');
      if (exportFormat === 'svg') {
        handleDownloadSvg();
        setStatus({ kind: 'ok', text: `Exportován vektorový soubor ${safeTitle}.svg.` });
        exportDialogRef.current?.close();
        return;
      }

      if (exportFormat === 'print') {
        const rendered = await renderAllPagesForExport(exportScale);
        if (rendered.length === 0) return;
        const win = window.open('', '_blank', 'width=1024,height=768');
        if (!win) {
          setStatus({ kind: 'err', text: 'Prohlížeč zablokoval tiskové okno (povol vyskakovací okna).' });
          return;
        }
        const first = rendered[0];
        const margin = printCropMarks ? '12mm' : '0';
        const pagesHtml = rendered
          .map(
            (pg) => `
            <div class="print-page">
              ${printCropMarks ? '<div class="crop-marks"></div>' : ''}
              <img src="${pg.dataUrl}" alt="${pg.name}" />
            </div>`
          )
          .join('');
        win.document.write(`<!doctype html>
<html lang="cs">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle} – Tisk / PDF</title>
  <style>
    @page { size: ${first.width}px ${first.height}px; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; background: #e2e8f0; font-family: system-ui, sans-serif; }
    .print-page {
      position: relative;
      width: ${first.width}px;
      height: ${first.height}px;
      margin: 0 auto;
      background: #fff;
      padding: ${margin};
      display: flex;
      align-items: center;
      justify-content: center;
      page-break-after: always;
    }
    .print-page:last-child { page-break-after: auto; }
    .print-page img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .crop-marks {
      position: absolute; inset: 4mm;
      border: 1px dashed rgba(15, 23, 42, 0.55);
      pointer-events: none;
    }
    .print-toolbar {
      position: fixed;
      top: 0; left: 0; right: 0;
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 18px;
      background: #0f172a;
      color: #ffffff;
      box-shadow: 0 4px 20px rgba(0,0,0,0.25);
      font-size: 13px;
    }
    .print-toolbar button {
      border: 0;
      border-radius: 8px;
      padding: 8px 14px;
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
    }
    .btn-print { background: #4f46e5; color: #fff; }
    .btn-print:hover { background: #4338ca; }
    .btn-close { background: #dc2626; color: #fff; }
    .btn-close:hover { background: #b91c1c; }
    .pages-wrap { padding-top: 64px; }
    @media print {
      body { background: #fff; }
      .print-toolbar { display: none !important; }
      .pages-wrap { padding-top: 0 !important; }
      .print-page { margin: 0; box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <span><strong>${safeTitle}</strong> (${rendered.length} str.)</span>
    <div style="display:flex;gap:8px;">
      <button type="button" class="btn-print" onclick="window.print()">Tisknout / PDF</button>
      <button type="button" class="btn-close" onclick="window.close(); history.back();">✕ Zavřít</button>
    </div>
  </div>
  <div class="pages-wrap">
    ${pagesHtml}
  </div>
  <script>window.onload = function() { setTimeout(function() { window.print(); }, 250); }; window.addEventListener('keydown', function(e) { if (e.key === 'Escape') { window.close(); } });</script>
</body>
</html>`);
        win.document.close();
        setStatus({ kind: 'ok', text: `Otevřeno tiskové okno (${rendered.length} str., ${exportScale * 100}% rozlišení).` });
        exportDialogRef.current?.close();
        return;
      }

      canvas.discardActiveObject();
      const origBg = canvas.backgroundColor;
      if (exportTransparent && (exportFormat === 'png' || exportFormat === 'webp')) {
        canvas.backgroundColor = '';
      }
      canvas.renderAll();

      const dataUrl = canvas.toDataURL({
        format: exportFormat,
        multiplier: exportScale,
        quality: exportFormat === 'png' ? 1 : exportQuality,
      });

      if (exportTransparent && (exportFormat === 'png' || exportFormat === 'webp')) {
        canvas.backgroundColor = origBg;
        canvas.renderAll();
      }

      const ext = exportFormat === 'jpeg' ? 'jpg' : exportFormat;
      const resTag = exportScale === 3 ? '300dpi' : exportScale === 2 ? '150dpi' : '72dpi';
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${safeTitle}-${resTag}.${ext}`;
      a.click();
      setStatus({ kind: 'ok', text: `Soubor ${safeTitle}-${resTag}.${ext} byl stažen.` });
      exportDialogRef.current?.close();
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? `Export selhal: ${err.message}` : 'Export selhal.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveProjectToNas() {
    const canvas = fabricRef.current;
    if (!canvas) return;
    setBusy(true);
    setStatus(null);
    try {
      const payload = JSON.stringify({
        width: canvas.width,
        height: canvas.height,
        background: bgColor,
        canvas: canvas.toJSON(),
      });
      const blob = new Blob([payload], { type: 'application/json' });
      const form = new FormData();
      form.append('file', blob, `${title.trim() || 'navrh'}.studio.json`);
      const res = await apiFetch<{ file: { id: string; name: string } }>('/files/upload', {
        method: 'POST',
        body: form,
      });
      setStatus({
        kind: 'ok',
        text: `Editovatelný projekt „${res.file.name}“ byl uložen na NAS.`,
        fileId: res.file.id,
      });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení projektu selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePngToNas() {
    setBusy(true);
    setStatus(null);
    try {
      const blob = await exportPngBlob();
      const form = new FormData();
      form.append('file', blob, `${title.trim() || 'navrh'}.png`);
      const res = await apiFetch<{ file: { id: string; name: string } }>('/files/upload', {
        method: 'POST',
        body: form,
      });
      setStatus({
        kind: 'ok',
        text: `Obrázek „${res.file.name}“ byl uložen na NAS.`,
        fileId: res.file.id,
      });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení PNG na NAS selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  // === KOUZELNÁ HŮLKA & AI NÁSTROJE (100% offline v prohlížeči) ===
  function getActiveImage(): fabric.FabricImage | null {
    const active = fabricRef.current?.getActiveObject();
    if (active instanceof fabric.FabricImage) return active;
    setStatus({ kind: 'err', text: 'Nejprve klikni na obrázek na plátně.' });
    return null;
  }

  function hexToRgb(hex: string): [number, number, number] {
    const clean = hex.replace('#', '');
    const num = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  async function replaceImagePixels(
    img: fabric.FabricImage,
    mutator: (data: Uint8ClampedArray, w: number, h: number) => void,
    label: string
  ) {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const el = img.getElement() as HTMLImageElement | HTMLCanvasElement;
    const w = img.width || el.width || 0;
    const h = img.height || el.height || 0;
    if (!w || !h) return;

    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(el, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    mutator(imgData.data, w, h);
    ctx.putImageData(imgData, 0, 0);

    const newImg = await fabric.FabricImage.fromURL(off.toDataURL('image/png'));
    newImg.set({
      left: img.left,
      top: img.top,
      scaleX: img.scaleX,
      scaleY: img.scaleY,
      angle: img.angle,
      opacity: img.opacity,
    });
    const idx = canvas.getObjects().indexOf(img);
    canvas.remove(img);
    canvas.insertAt(idx >= 0 ? idx : canvas.getObjects().length, newImg);
    canvas.setActiveObject(newImg);
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
    setStatus({ kind: 'ok', text: label });
  }

  async function runMagicWandRemoveColor(autoDetectCorners: boolean) {
    const img = getActiveImage();
    if (!img) return;
    const tol = wandTolerance;
    const [manualR, manualG, manualB] = hexToRgb(wandTargetColor);

    await replaceImagePixels(
      img,
      (data, w, h) => {
        let tr = manualR;
        let tg = manualG;
        let tb = manualB;
        if (autoDetectCorners) {
          const corners = [
            0,
            (w - 1) * 4,
            (h - 1) * w * 4,
            ((h - 1) * w + (w - 1)) * 4,
          ];
          let sr = 0, sg = 0, sb = 0, count = 0;
          for (const i of corners) {
            if (data[i + 3] > 20) {
              sr += data[i];
              sg += data[i + 1];
              sb += data[i + 2];
              count++;
            }
          }
          if (count > 0) {
            tr = Math.round(sr / count);
            tg = Math.round(sg / count);
            tb = Math.round(sb / count);
          }
        }

        const tolSq = tol * tol * 3;
        for (let i = 0; i < data.length; i += 4) {
          const dr = data[i] - tr;
          const dg = data[i + 1] - tg;
          const db = data[i + 2] - tb;
          const distSq = dr * dr + dg * dg + db * db;
          if (distSq <= tolSq) {
            const ratio = Math.sqrt(distSq / tolSq);
            data[i + 3] = ratio < 0.7 ? 0 : Math.round(data[i + 3] * ((ratio - 0.7) / 0.3));
          }
        }
      },
      autoDetectCorners
        ? 'Pozadí obrázku bylo automaticky odstraněno (průhledné).'
        : `Barva ${wandTargetColor} byla odstraněna (tolerance ${tol}).`
    );
  }

  function applyImageFilter(kind: 'enhance' | 'grayscale' | 'sepia' | 'contrast' | 'blur' | 'invert' | 'pixelate' | 'sharpen' | 'reset') {
    const canvas = fabricRef.current;
    const img = getActiveImage();
    if (!canvas || !img) return;
    const F = fabric.filters;
    if (kind === 'reset') {
      img.filters = [];
    } else if (kind === 'enhance') {
      img.filters = [
        new F.Brightness({ brightness: 0.06 }),
        new F.Contrast({ contrast: 0.16 }),
        new F.Saturation({ saturation: 0.18 }),
      ];
    } else if (kind === 'grayscale') {
      img.filters = [new F.Grayscale(), new F.Contrast({ contrast: 0.2 })];
    } else if (kind === 'sepia') {
      img.filters = [new F.Sepia()];
    } else if (kind === 'contrast') {
      img.filters = [new F.Contrast({ contrast: 0.35 })];
    } else if (kind === 'blur') {
      img.filters = [new F.Blur({ blur: 0.28 })];
    } else if (kind === 'invert') {
      img.filters = [new F.Invert()];
    } else if (kind === 'pixelate') {
      img.filters = [new F.Pixelate({ blocksize: 10 })];
    } else if (kind === 'sharpen') {
      img.filters = [
        new F.Convolute({
          matrix: [0, -1, 0, -1, 5, -1, 0, -1, 0],
        }),
      ];
    }
    img.applyFilters();
    canvas.renderAll();
    pushHistory(canvas);
    setStatus({ kind: 'ok', text: kind === 'reset' ? 'Filtry byly resetovány.' : 'Efekt byl aplikován.' });
  }

  // ===== Kreslení štětcem (volná ruka) =====
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    if (toolMode === 'draw') {
      const brush = new fabric.PencilBrush(canvas);
      brush.color = brushColor;
      brush.width = brushSize;
      canvas.freeDrawingBrush = brush;
      canvas.isDrawingMode = true;
    } else {
      canvas.isDrawingMode = false;
    }
    canvas.renderAll();
  }, [toolMode, brushColor, brushSize]);

  // ===== Interaktivní ořez (Crop) vybraného obrázku =====
  function cancelCrop() {
    const canvas = fabricRef.current;
    if (canvas && cropRectRef.current) {
      canvas.remove(cropRectRef.current);
      cropRectRef.current = null;
    }
    if (cropTargetRef.current && canvas) {
      cropTargetRef.current.set({ selectable: true, evented: true });
      canvas.setActiveObject(cropTargetRef.current);
    }
    cropTargetRef.current = null;
    setToolMode('select');
    canvas?.renderAll();
  }

  function startCropMode(aspect: 'free' | '1:1' | '4:3' | '16:9' = cropAspect) {
    const canvas = fabricRef.current;
    const img = getActiveImage();
    if (!canvas || !img) {
      setStatus({ kind: 'err', text: 'Nejdřív vyber obrázek, který chceš oříznout.' });
      return;
    }
    if (cropRectRef.current) {
      canvas.remove(cropRectRef.current);
      cropRectRef.current = null;
    }
    setCropAspect(aspect);
    setToolMode('crop');
    cropTargetRef.current = img;

    const bounds = img.getBoundingRect();
    let w = bounds.width * 0.8;
    let h = bounds.height * 0.8;
    if (aspect === '1:1') {
      const s = Math.min(w, h);
      w = s;
      h = s;
    } else if (aspect === '4:3') {
      h = Math.min(h, (w * 3) / 4);
      w = (h * 4) / 3;
    } else if (aspect === '16:9') {
      h = Math.min(h, (w * 9) / 16);
      w = (h * 16) / 9;
    }

    const rect = new fabric.Rect({
      left: bounds.left + (bounds.width - w) / 2,
      top: bounds.top + (bounds.height - h) / 2,
      width: Math.max(24, w),
      height: Math.max(24, h),
      fill: 'rgba(37, 99, 235, 0.14)',
      stroke: '#2563eb',
      strokeWidth: 2,
      strokeDashArray: [8, 5],
      cornerColor: '#2563eb',
      cornerStyle: 'circle',
      cornerSize: 12,
      transparentCorners: false,
      hasRotatingPoint: false,
      lockRotation: true,
    });
    img.set({ selectable: false, evented: false });
    cropRectRef.current = rect;
    canvas.add(rect);
    canvas.setActiveObject(rect);
    canvas.renderAll();
  }

  async function applyCrop() {
    const canvas = fabricRef.current;
    const rect = cropRectRef.current;
    const img = cropTargetRef.current;
    if (!canvas || !rect || !img) {
      setStatus({ kind: 'err', text: 'Nejdřív spusť režim ořezu na vybraném obrázku.' });
      return;
    }

    try {
      const imgBounds = img.getBoundingRect();
      const rectBounds = rect.getBoundingRect();

      const ix = Math.max(imgBounds.left, rectBounds.left);
      const iy = Math.max(imgBounds.top, rectBounds.top);
      const ir = Math.min(imgBounds.left + imgBounds.width, rectBounds.left + rectBounds.width);
      const ib = Math.min(imgBounds.top + imgBounds.height, rectBounds.top + rectBounds.height);
      const cw = Math.max(10, ir - ix);
      const ch = Math.max(10, ib - iy);

      const scaleX = img.scaleX || 1;
      const scaleY = img.scaleY || 1;
      const srcEl = img.getElement() as HTMLImageElement | HTMLCanvasElement;
      const natW = (srcEl as HTMLImageElement).naturalWidth || srcEl.width || img.width || 1;
      const natH = (srcEl as HTMLImageElement).naturalHeight || srcEl.height || img.height || 1;
      const ratioX = natW / (img.width || natW);
      const ratioY = natH / (img.height || natH);

      const sx = Math.max(0, Math.round(((ix - imgBounds.left) / scaleX) * ratioX));
      const sy = Math.max(0, Math.round(((iy - imgBounds.top) / scaleY) * ratioY));
      const sw = Math.max(1, Math.min(natW - sx, Math.round((cw / scaleX) * ratioX)));
      const sh = Math.max(1, Math.min(natH - sy, Math.round((ch / scaleY) * ratioY)));

      const off = document.createElement('canvas');
      off.width = sw;
      off.height = sh;
      const ctx = off.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(srcEl, sx, sy, sw, sh, 0, 0, sw, sh);

      const croppedUrl = off.toDataURL('image/png');
      const newImg = await fabric.FabricImage.fromURL(croppedUrl, { crossOrigin: 'anonymous' });
      newImg.set({
        left: ix,
        top: iy,
        scaleX: cw / (newImg.width || 1),
        scaleY: ch / (newImg.height || 1),
      });

      canvas.remove(rect);
      canvas.remove(img);
      cropRectRef.current = null;
      cropTargetRef.current = null;

      canvas.add(newImg);
      canvas.setActiveObject(newImg);
      setToolMode('select');
      canvas.renderAll();
      syncLayers(canvas);
      pushHistory(canvas);
      setStatus({ kind: 'ok', text: `Obrázek oříznut na ${sw} × ${sh} px.` });
    } catch (err) {
      cancelCrop();
      setStatus({
        kind: 'err',
        text:
          err instanceof Error
            ? `Ořez selhal (zkus obrázek znovu vložit): ${err.message}`
            : 'Ořez obrázku selhal.',
      });
    }
  }

  // ===== Smart Background Erase (Flood-fill z okrajů + vyhlazení hran) =====
  async function runSmartBackgroundErase() {
    const img = getActiveImage();
    if (!img) {
      setStatus({ kind: 'err', text: 'Nejdřív vyber obrázek pro odstranění pozadí.' });
      return;
    }
    setBgEraseBusy(true);
    try {
      const tol = wandTolerance;
      await replaceImagePixels(
        img,
        (data, w, h) => {
          // Vzorkujeme barvu pozadí ze 4 rohů a okrajů
          const samples: Array<[number, number, number]> = [];
          const sampleStep = Math.max(1, Math.floor(Math.min(w, h) / 16));
          for (let x = 0; x < w; x += sampleStep) {
            for (const y of [0, h - 1]) {
              const i = (y * w + x) * 4;
              if (data[i + 3] > 20) samples.push([data[i], data[i + 1], data[i + 2]]);
            }
          }
          for (let y = 0; y < h; y += sampleStep) {
            for (const x of [0, w - 1]) {
              const i = (y * w + x) * 4;
              if (data[i + 3] > 20) samples.push([data[i], data[i + 1], data[i + 2]]);
            }
          }
          if (samples.length === 0) return;

          const avg = samples.reduce(
            (acc, s) => [acc[0] + s[0], acc[1] + s[1], acc[2] + s[2]],
            [0, 0, 0]
          );
          const tr = Math.round(avg[0] / samples.length);
          const tg = Math.round(avg[1] / samples.length);
          const tb = Math.round(avg[2] / samples.length);

          const tolSq = tol * tol * 3;
          const softTolSq = (tol + 18) * (tol + 18) * 3;
          const total = w * h;
          const visited = new Uint8Array(total);
          const queue = new Int32Array(total);
          let head = 0;
          let tail = 0;

          const colorDistSq = (idx: number) => {
            const o = idx * 4;
            const dr = data[o] - tr;
            const dg = data[o + 1] - tg;
            const db = data[o + 2] - tb;
            return dr * dr + dg * dg + db * db;
          };

          const enqueue = (idx: number) => {
            if (idx < 0 || idx >= total || visited[idx]) return;
            const o = idx * 4;
            if (data[o + 3] <= 5) {
              visited[idx] = 1;
              return;
            }
            if (colorDistSq(idx) <= softTolSq) {
              visited[idx] = 1;
              queue[tail++] = idx;
            }
          };

          for (let x = 0; x < w; x++) {
            enqueue(x);
            enqueue((h - 1) * w + x);
          }
          for (let y = 0; y < h; y++) {
            enqueue(y * w);
            enqueue(y * w + (w - 1));
          }

          while (head < tail) {
            const idx = queue[head++];
            const o = idx * 4;
            const dSq = colorDistSq(idx);
            if (dSq <= tolSq) {
              data[o + 3] = 0;
            } else {
              const ratio = (Math.sqrt(dSq) - Math.sqrt(tolSq)) / (Math.sqrt(softTolSq) - Math.sqrt(tolSq));
              data[o + 3] = Math.round(data[o + 3] * Math.max(0, Math.min(1, ratio)));
            }

            const x = idx % w;
            const y = (idx - x) / w;
            if (x > 0) enqueue(idx - 1);
            if (x < w - 1) enqueue(idx + 1);
            if (y > 0) enqueue(idx - w);
            if (y < h - 1) enqueue(idx + w);
          }
        },
        'Pozadí bylo odstraněno (flood-fill z okrajů zachová vnitřní barvy).'
      );
    } finally {
      setBgEraseBusy(false);
    }
  }

  function centerActiveObject() {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!canvas || !active) return;
    canvas.centerObject(active);
    active.setCoords();
    canvas.renderAll();
    pushHistory(canvas);
  }

  function fitActiveImageToCanvas() {
    const canvas = fabricRef.current;
    const img = getActiveImage();
    if (!canvas || !img) return;
    const scale = Math.max((canvas.width || 1) / (img.width || 1), (canvas.height || 1) / (img.height || 1));
    img.scale(scale);
    canvas.centerObject(img);
    canvas.sendObjectToBack(img);
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
    setStatus({ kind: 'ok', text: 'Obrázek byl roztažen jako pozadí.' });
  }

  async function runAiPromptCommand(customPrompt?: string) {
    const prompt = (customPrompt ?? aiPrompt).trim();
    if (!prompt) return;
    setAiPromptBusy(true);
    setStatus(null);
    setAiFeedback({ kind: 'working', text: `AI zpracovává: „${prompt}“…` });
    try {
      const res = await apiFetch<{
        plan: {
          removeBg: boolean;
          removeBgColor: string | null;
          tolerance: number;
          filter: 'enhance' | 'grayscale' | 'sepia' | 'contrast' | 'blur' | 'invert' | 'reset' | null;
          opacity: number | null;
          rotate: number | null;
          flipX: boolean;
          flipY: boolean;
          center: boolean;
          fitBackground: boolean;
          addText: string | null;
          explanation: string;
          source: 'ai' | 'heuristic';
        };
      }>('/ai/image-command', {
        method: 'POST',
        body: JSON.stringify({ prompt }),
      });
      const plan = res.plan;
      const canvas = fabricRef.current;

      if (plan.removeBg) {
        if (plan.removeBgColor) setWandTargetColor(plan.removeBgColor);
        setWandTolerance(plan.tolerance);
        await runMagicWandRemoveColor(!plan.removeBgColor);
      }
      if (plan.filter) {
        applyImageFilter(plan.filter);
      }
      const active = canvas?.getActiveObject();
      if (canvas && active) {
        if (plan.opacity !== null) active.set('opacity', plan.opacity);
        if (plan.rotate !== null) active.set('angle', (active.angle ?? 0) + plan.rotate);
        if (plan.flipX) active.set('flipX', !active.flipX);
        if (plan.flipY) active.set('flipY', !active.flipY);
        active.setCoords();
        if (plan.fitBackground) fitActiveImageToCanvas();
        else if (plan.center) centerActiveObject();
        else {
          canvas.renderAll();
          pushHistory(canvas);
        }
      }
      if (plan.addText && canvas) {
        const isLight = ['#ffffff', '#f8fafc', '#e2e8f0', '#eff6ff'].includes(bgColor.toLowerCase());
        const t = new fabric.IText(plan.addText, {
          left: 80,
          top: Math.round((canvas.height || 720) * 0.42),
          fontSize: 52,
          fontWeight: 'bold',
          fontFamily: selectedFont,
          fill: isLight ? '#0f172a' : '#ffffff',
        });
        canvas.add(t);
        canvas.setActiveObject(t);
        canvas.renderAll();
        syncLayers(canvas);
        pushHistory(canvas);
      }
      const doneText = `${plan.explanation} (${plan.source === 'ai' ? 'AI model' : 'lokálně offline'})`;
      setStatus({ kind: 'ok', text: doneText });
      setAiFeedback({ kind: 'ok', text: doneText });
      if (!customPrompt) setAiPrompt('');
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'AI příkaz selhal.';
      setStatus({ kind: 'err', text: errText });
      setAiFeedback({ kind: 'err', text: errText });
    } finally {
      setAiPromptBusy(false);
    }
  }

  // === SPOJOVÁNÍ VÍCE OBRÁZKŮ (AI Koláž / Merge) & POKROČILÉ ÚPRAVY ===
  function getAllCanvasImages(): fabric.FabricImage[] {
    const canvas = fabricRef.current;
    if (!canvas) return [];
    return canvas.getObjects().filter((o): o is fabric.FabricImage => o instanceof fabric.FabricImage);
  }

  function mergeImagesLayout(mode: 'row' | 'column' | 'grid' | 'blend') {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const imgs = getAllCanvasImages();
    if (imgs.length < 2) {
      setAiFeedback({ kind: 'err', text: 'Pro spojení vlož na plátno alespoň 2 obrázky.' });
      return;
    }

    const cw = canvas.width || 1280;
    const ch = canvas.height || 720;
    const gap = 24;

    if (mode === 'row') {
      const cellW = (cw - gap * (imgs.length + 1)) / imgs.length;
      const cellH = ch - gap * 2;
      imgs.forEach((img, i) => {
        const scale = Math.min(cellW / (img.width || 1), cellH / (img.height || 1));
        img.set({ scaleX: scale, scaleY: scale, angle: 0, opacity: 1 });
        img.set({
          left: gap + i * (cellW + gap) + (cellW - (img.width || 0) * scale) / 2,
          top: gap + (cellH - (img.height || 0) * scale) / 2,
        });
        img.setCoords();
      });
    } else if (mode === 'column') {
      const cellW = cw - gap * 2;
      const cellH = (ch - gap * (imgs.length + 1)) / imgs.length;
      imgs.forEach((img, i) => {
        const scale = Math.min(cellW / (img.width || 1), cellH / (img.height || 1));
        img.set({ scaleX: scale, scaleY: scale, angle: 0, opacity: 1 });
        img.set({
          left: gap + (cellW - (img.width || 0) * scale) / 2,
          top: gap + i * (cellH + gap) + (cellH - (img.height || 0) * scale) / 2,
        });
        img.setCoords();
      });
    } else if (mode === 'grid') {
      const cols = Math.ceil(Math.sqrt(imgs.length));
      const rows = Math.ceil(imgs.length / cols);
      const cellW = (cw - gap * (cols + 1)) / cols;
      const cellH = (ch - gap * (rows + 1)) / rows;
      imgs.forEach((img, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const scale = Math.min(cellW / (img.width || 1), cellH / (img.height || 1));
        img.set({ scaleX: scale, scaleY: scale, angle: 0, opacity: 1 });
        img.set({
          left: gap + col * (cellW + gap) + (cellW - (img.width || 0) * scale) / 2,
          top: gap + row * (cellH + gap) + (cellH - (img.height || 0) * scale) / 2,
        });
        img.setCoords();
      });
    } else {
      // Double-exposure / Blend
      imgs.forEach((img, idx) => {
        const scale = Math.max(cw / (img.width || 1), ch / (img.height || 1));
        img.set({
          scaleX: scale,
          scaleY: scale,
          angle: 0,
          opacity: idx === 0 ? 1 : Number((0.55 / Math.max(1, imgs.length - 1) + 0.15).toFixed(2)),
        });
        canvas.centerObject(img);
        img.setCoords();
      });
    }

    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
    const label =
      mode === 'row'
        ? 'Obrázky spojeny vedle sebe.'
        : mode === 'column'
        ? 'Obrázky spojeny pod sebe.'
        : mode === 'grid'
        ? 'Vytvořena AI koláž (mřížka).'
        : 'Obrázky prolnuty (dvojexpozice).';
    setAiFeedback({ kind: 'ok', text: label });
    setStatus({ kind: 'ok', text: label });
  }

  async function flattenAllImagesToOne() {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const imgs = getAllCanvasImages();
    if (imgs.length < 2) {
      setAiFeedback({ kind: 'err', text: 'Pro sloučení do jedné vrstvy vlož alespoň 2 obrázky.' });
      return;
    }
    canvas.discardActiveObject();
    canvas.renderAll();
    const dataUrl = canvas.toDataURL({ format: 'png', multiplier: 1 });
    const merged = await fabric.FabricImage.fromURL(dataUrl);
    canvas.clear();
    canvas.backgroundColor = bgColor;
    merged.set({ left: 0, top: 0 });
    canvas.add(merged);
    canvas.setActiveObject(merged);
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
    setAiFeedback({ kind: 'ok', text: `Sloučeno ${imgs.length} obrázků do jedné vrstvy.` });
  }

  function applyColorAdjustments(b: number, c: number, s: number) {
    const canvas = fabricRef.current;
    const img = getActiveImage();
    if (!canvas || !img) return;
    const F = fabric.filters;
    img.filters = [
      new F.Brightness({ brightness: b }),
      new F.Contrast({ contrast: c }),
      new F.Saturation({ saturation: s }),
    ];
    img.applyFilters();
    canvas.renderAll();
    pushHistory(canvas);
  }

  function applyImageMask(shape: 'rounded' | 'circle' | 'none') {
    const canvas = fabricRef.current;
    const img = getActiveImage();
    if (!canvas || !img) return;
    const w = img.width || 100;
    const h = img.height || 100;
    if (shape === 'none') {
      img.clipPath = undefined;
    } else if (shape === 'rounded') {
      img.clipPath = new fabric.Rect({
        width: w,
        height: h,
        rx: Math.min(w, h) * 0.1,
        ry: Math.min(w, h) * 0.1,
        originX: 'center',
        originY: 'center',
      });
    } else {
      img.clipPath = new fabric.Circle({
        radius: Math.min(w, h) / 2,
        originX: 'center',
        originY: 'center',
      });
    }
    canvas.renderAll();
    pushHistory(canvas);
    setAiFeedback({
      kind: 'ok',
      text: shape === 'none' ? 'Výřez byl zrušen.' : shape === 'circle' ? 'Kruhový výřez použit.' : 'Zaoblené rohy použity.',
    });
  }

  function applyShadowToActive(
    enabled: boolean,
    color = shadowColor,
    blur = shadowBlur,
    offsetX = shadowOffsetX,
    offsetY = shadowOffsetY
  ) {
    const canvas = fabricRef.current;
    const obj = canvas?.getActiveObject();
    if (!canvas || !obj) {
      setStatus({ kind: 'err', text: 'Nejdřív vyber objekt na plátně.' });
      return;
    }
    setShadowEnabled(enabled);
    if (!enabled) {
      obj.set({ shadow: null });
    } else {
      const [r, g, b] = hexToRgb(color);
      obj.set({
        shadow: new fabric.Shadow({
          color: `rgba(${r}, ${g}, ${b}, 0.42)`,
          blur,
          offsetX,
          offsetY,
        }),
      });
    }
    canvas.renderAll();
    pushHistory(canvas);
  }

  function toggleImageShadow() {
    const canvas = fabricRef.current;
    const obj = canvas?.getActiveObject();
    if (!canvas || !obj) {
      setStatus({ kind: 'err', text: 'Nejdřív vyber objekt na plátně.' });
      return;
    }
    const next = !obj.shadow;
    applyShadowToActive(next);
    setAiFeedback({ kind: 'ok', text: next ? 'Přidán stín k vybranému objektu.' : 'Stín odebrán.' });
  }

  function transformActiveImage(action: 'flipX' | 'flipY' | 'rot90') {
    const canvas = fabricRef.current;
    const img = getActiveImage();
    if (!canvas || !img) return;
    if (action === 'flipX') img.set('flipX', !img.flipX);
    if (action === 'flipY') img.set('flipY', !img.flipY);
    if (action === 'rot90') img.set('angle', ((img.angle ?? 0) + 90) % 360);
    img.setCoords();
    canvas.renderAll();
    pushHistory(canvas);
  }

  function applyStudioTemplate(tpl: StudioTemplateDef) {
    const canvas = fabricRef.current;
    if (!canvas) return;
    canvas.clear();
    canvas.setDimensions({ width: tpl.width, height: tpl.height });
    canvas.backgroundColor = tpl.bg;
    setBgColor(tpl.bg);
    tpl.build(canvas);
    canvas.renderAll();
    const fit = Math.min(820 / tpl.width, 560 / tpl.height, 0.85);
    setZoom(Number(fit.toFixed(2)));
    setTitle(tpl.name);
    syncLayers(canvas);
    pushHistory(canvas);
    setStatus({ kind: 'ok', text: `Šablona „${tpl.name}“ načtena – dvojklikem upravíš texty.` });
  }

  async function handleGenerateAiImage(e: React.FormEvent) {
    e.preventDefault();
    const prompt = aiGenPrompt.trim();
    if (!prompt) return;
    setAiGenBusy(true);
    setAiFeedback({ kind: 'working', text: 'Generuji nový obrázek přes AI API… (může trvat 10–30 s)' });
    try {
      const res = await apiFetch<{ ok: boolean; dataUrl: string }>('/ai/generate-image', {
        method: 'POST',
        body: JSON.stringify({ prompt, size: '1024x1024' }),
      });
      await addImageFromDataUrl(res.dataUrl);
      setAiGenPrompt('');
      setAiFeedback({ kind: 'ok', text: 'AI obrázek byl vygenerován a vložen na plátno.' });
    } catch (err) {
      setAiFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Generování obrázku selhalo.' });
    } finally {
      setAiGenBusy(false);
    }
  }

  function serializeCanvasSafe(canvas: fabric.Canvas): string {
    canvas.discardActiveObject();
    canvas.renderAll();
    const obj = canvas.toJSON() as Record<string, unknown>;
    obj.background = canvas.backgroundColor || bgColor || '#ffffff';
    return JSON.stringify(obj);
  }

  async function restoreCanvasSafe(canvas: fabric.Canvas, jsonStr: string | null, fallbackBg: string) {
    if (jsonStr) {
      const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
      await canvas.loadFromJSON(parsed);
      canvas.backgroundColor = (parsed.background as string) || fallbackBg || '#ffffff';
    } else {
      canvas.clear();
      canvas.backgroundColor = fallbackBg || '#ffffff';
    }
    canvas.renderAll();
  }

  async function switchPage(nextPageId: string) {
    const canvas = fabricRef.current;
    if (!canvas || nextPageId === activePageId) return;
    const currentSnapshot = serializeCanvasSafe(canvas);
    const currentBg = String(canvas.backgroundColor || bgColor || '#ffffff');
    const updated = pages.map((p) =>
      p.id === activePageId
        ? { ...p, json: currentSnapshot, width: canvas.width || p.width, height: canvas.height || p.height, bg: currentBg }
        : p
    );
    const target = updated.find((p) => p.id === nextPageId);
    if (!target) return;
    setPages(updated);
    setActivePageId(nextPageId);
    canvas.setDimensions({ width: target.width, height: target.height });
    setBgColor(target.bg);
    await restoreCanvasSafe(canvas, target.json, target.bg);
    syncLayers(canvas);
    pushHistory(canvas);
  }

  async function addNewPage() {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const currentSnapshot = serializeCanvasSafe(canvas);
    const currentBg = String(canvas.backgroundColor || bgColor || '#ffffff');
    const newId = `page-${Date.now()}`;
    const newPage = {
      id: newId,
      name: `Stránka ${pages.length + 1}`,
      json: null,
      width: canvas.width || preset.width,
      height: canvas.height || preset.height,
      bg: currentBg,
    };
    setPages((prev) => [
      ...prev.map((p) =>
        p.id === activePageId
          ? { ...p, json: currentSnapshot, width: canvas.width || p.width, height: canvas.height || p.height, bg: currentBg }
          : p
      ),
      newPage,
    ]);
    setActivePageId(newId);
    await restoreCanvasSafe(canvas, null, currentBg);
    syncLayers(canvas);
    pushHistory(canvas);
  }

  function addSmartHeadline() {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const slogans = [
      'Profesionální řešení na míru',
      'Spolehlivý servis & revize',
      'Novinka pro naše zákazníky',
      'Kvalita, na kterou se spolehnete',
    ];
    const pick = slogans[Math.floor(Math.random() * slogans.length)];
    const isLight = ['#ffffff', '#f8fafc', '#e2e8f0', '#eff6ff'].includes(bgColor.toLowerCase());
    const t = new fabric.IText(pick, {
      left: 80,
      top: Math.round((canvas.height || 720) * 0.4),
      fontSize: 54,
      fontWeight: 'bold',
      fontFamily: 'system-ui, sans-serif',
      fill: isLight ? '#0f172a' : '#ffffff',
    });
    canvas.add(t);
    canvas.setActiveObject(t);
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
  }

  async function duplicateActivePage() {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const currentSnapshot = serializeCanvasSafe(canvas);
    const currentBg = String(canvas.backgroundColor || bgColor || '#ffffff');
    const newId = `page-${Date.now()}`;
    const newPage = {
      id: newId,
      name: `Stránka ${pages.length + 1}`,
      json: currentSnapshot,
      width: canvas.width || preset.width,
      height: canvas.height || preset.height,
      bg: currentBg,
    };
    setPages((prev) => [
      ...prev.map((p) =>
        p.id === activePageId
          ? { ...p, json: currentSnapshot, width: canvas.width || p.width, height: canvas.height || p.height, bg: currentBg }
          : p
      ),
      newPage,
    ]);
    setActivePageId(newId);
    await restoreCanvasSafe(canvas, currentSnapshot, currentBg);
    syncLayers(canvas);
    pushHistory(canvas);
    setStatus({ kind: 'ok', text: `Stránka byla duplikována včetně celého obsahu jako „${newPage.name}“.` });
  }

  async function deletePageById(pageId: string) {
    if (pages.length <= 1) return;
    const remaining = pages.filter((p) => p.id !== pageId);
    setPages(remaining);
    if (activePageId === pageId) {
      const next = remaining[Math.max(0, remaining.length - 1)];
      setActivePageId(next.id);
      const canvas = fabricRef.current;
      if (canvas) {
        canvas.setDimensions({ width: next.width, height: next.height });
        if (next.json) {
          await canvas.loadFromJSON(JSON.parse(next.json));
        } else {
          canvas.clear();
          canvas.backgroundColor = next.bg;
        }
        setBgColor(next.bg);
        canvas.renderAll();
        syncLayers(canvas);
      }
    }
  }

  return (
    <AppShell fullWidth>
      {/* Canva-style Gradient Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-2 mb-3 rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-sky-500 px-4 py-2.5 text-white shadow-md">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={clearCanvas}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors"
            title="Nové prázdné plátno"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            Nový
          </button>
          <button
            type="button"
            onClick={openNasProjectPicker}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Otevřít z NAS
          </button>

          <div className="h-5 w-px bg-white/25 mx-0.5 hidden sm:block" />

          <div className="inline-flex rounded-xl bg-white/15 p-0.5">
            <button
              type="button"
              disabled={!canUndo}
              onClick={() => restoreHistory(historyIdxRef.current - 1)}
              className="p-1.5 rounded-lg hover:bg-white/20 disabled:opacity-35 cursor-pointer"
              title="Zpět (Undo)"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={() => restoreHistory(historyIdxRef.current + 1)}
              className="p-1.5 rounded-lg hover:bg-white/20 disabled:opacity-35 cursor-pointer"
              title="Znovu (Redo)"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <input
            aria-label="Název návrhu"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="rounded-xl bg-white/15 hover:bg-white/20 focus:bg-white focus:text-slate-900 placeholder-white/70 px-3 py-1.5 text-sm font-semibold w-44 sm:w-56 outline-none transition-colors"
          />

          <select
            aria-label="Formát plátna"
            value={preset.id}
            onChange={(e) => {
              const found = PRESETS.find((p) => p.id === e.target.value);
              if (found) applyPreset(found);
            }}
            className="hidden xl:block rounded-xl bg-white/15 hover:bg-white/25 px-2.5 py-1.5 text-xs font-medium text-white outline-none cursor-pointer [&>option]:text-slate-900"
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => exportDialogRef.current?.showModal()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors"
            title="Pokročilý export a tisk (PDF, 300 DPI, ořezové značky)"
          >
            <Printer className="h-3.5 w-3.5" />
            {t('design.printExport')}
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1 rounded-xl bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            PNG
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1 rounded-xl bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors"
          >
            SVG
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSaveProjectToNas}
            className="inline-flex items-center gap-1 rounded-xl bg-white/20 hover:bg-white/30 px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors"
          >
            <Save className="h-3.5 w-3.5" />
            {t('design.saveProject')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSavePngToNas}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white text-indigo-700 hover:bg-indigo-50 disabled:opacity-60 px-3.5 py-1.5 text-xs font-bold shadow-sm cursor-pointer transition-colors"
          >
            <HardDrive className="h-3.5 w-3.5" />
            {t('design.saveNas')}
          </button>
        </div>
      </header>

      {status && (
        <div
          role="status"
          className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${
            status.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
          }`}
        >
          <span className="flex items-center gap-2">
            {status.kind === 'ok' ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
            {status.text}
          </span>
          {status.fileId && (
            <Link href="/files" className="underline font-medium">
              Zobrazit v souborech
            </Link>
          )}
        </div>
      )}

      {/* Canva-style Studio Workspace: Thin dark icon rail + Collapsible drawer + Clean canvas */}
      <div className="flex flex-col lg:flex-row rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm h-[calc(100vh-132px)] min-h-[580px]">
        {/* Thin Canva Icon Rail */}
        <nav
          aria-label="Nástroje editoru"
          className="flex lg:flex-col shrink-0 bg-[#18191b] text-slate-400 p-1.5 gap-1 lg:w-[76px] overflow-x-auto lg:overflow-visible"
        >
          {(
            [
              { key: 'templates', label: t('design.tabTemplates'), icon: LayoutTemplate },
              { key: 'photos', label: t('design.tabPhotos'), icon: ImageIcon },
              { key: 'elements', label: t('design.tabElements'), icon: Type },
              { key: 'magic', label: t('design.tabAi'), icon: Wand2 },
              { key: 'style', label: t('design.tabStyle'), icon: SunMedium },
              { key: 'layers', label: t('design.tabLayers'), icon: Layers },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = leftTab === item.key && drawerOpen;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  if (leftTab === item.key) {
                    setDrawerOpen((o) => !o);
                  } else {
                    setLeftTab(item.key);
                    setDrawerOpen(true);
                  }
                }}
                className={`relative flex flex-col items-center justify-center gap-1 rounded-xl py-2.5 px-2 text-[10px] font-medium transition-all cursor-pointer min-w-[60px] lg:w-full ${
                  active
                    ? 'bg-white/15 text-white shadow-inner'
                    : 'hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{item.label}</span>
                {item.key === 'layers' && layers.length > 0 && (
                  <span className="absolute top-1 right-1 rounded-full bg-indigo-500 text-white text-[9px] font-bold px-1 leading-tight">
                    {layers.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Collapsible Drawer */}
        {drawerOpen && (
        <aside className="lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col bg-white dark:bg-slate-900">
          <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              {leftTab === 'templates'
                ? 'Šablony a formáty'
                : leftTab === 'photos'
                ? 'Knihovna obrázků'
                : leftTab === 'elements'
                ? 'Text, tvary a média'
                : leftTab === 'magic'
                ? 'AI & úpravy fotek'
                : leftTab === 'style'
                ? 'Barvy a styl'
                : `Vrstvy (${layers.length})`}
            </h2>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Skrýt panel"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {leftTab === 'templates' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Formáty papíru a plátna
                  </h2>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PRESETS.map((p) => {
                      const active = preset.id === p.id;
                      const isLandscape = p.width > p.height;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => applyPreset(p)}
                          className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center transition-all cursor-pointer ${
                            active
                              ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 shadow-xs'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-300'
                          }`}
                        >
                          <span
                            className={`rounded-sm border-2 ${
                              active ? 'border-indigo-500 bg-white dark:bg-slate-950' : 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800'
                            } ${
                              p.width === p.height
                                ? 'h-6 w-6'
                                : isLandscape
                                ? 'h-4 w-7'
                                : 'h-7 w-5'
                            }`}
                          />
                          <span className="text-[10px] font-semibold leading-tight">
                            {p.label.split(' (')[0]}
                          </span>
                          <span className="text-[9px] text-slate-400">
                            {p.width}×{p.height}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Firemní šablony (offline)
                  </h2>
                  <div className="grid grid-cols-1 gap-2">
                  {STUDIO_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyStudioTemplate(tpl)}
                      className="group text-left rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 hover:border-blue-500 transition-colors cursor-pointer bg-white dark:bg-slate-900"
                    >
                      <div className={`h-14 bg-gradient-to-br ${tpl.previewColor} p-2.5 flex items-end`}>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-white/90">
                          {tpl.category}
                        </span>
                      </div>
                      <div className="px-3 py-2 text-xs font-medium group-hover:text-blue-600">
                        {tpl.name}
                      </div>
                    </button>
                  ))}
                </div>
                </div>
              </div>
            )}

            {leftTab === 'photos' && (
              <div className="space-y-3">
                {/* Připojené placené / API fotobanky (Creative Fabrica, Pexels, Unsplash…) */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/50 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Připojené fotobanky
                    </span>
                    <Link href="/settings" className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline font-medium">
                      Nastavit účty
                    </Link>
                  </div>
                  {stockAccounts.length === 0 ? (
                    <p className="text-[10px] text-slate-400">
                      Přidej účet Creative Fabrica, Shutterstock, Pexels nebo Unsplash v <strong>Nastavení → Moduly</strong>.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {stockAccounts.map((acc) => {
                        const isApi = ['pexels', 'unsplash', 'pixabay'].includes(acc.provider) && acc.hasApiKey;
                        return isApi ? (
                          <button
                            key={acc.id}
                            type="button"
                            disabled={stockSearchBusy || !stockQuery.trim()}
                            onClick={() => searchConnectedStock(acc.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-2.5 py-1 text-[10px] font-semibold cursor-pointer"
                          >
                            {stockSearchBusy ? 'Hledám…' : `Hledat v ${acc.name}`}
                          </button>
                        ) : (
                          <a
                            key={acc.id}
                            href={acc.portalUrl || 'https://www.creativefabrica.com/'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:border-indigo-400 px-2.5 py-1 text-[10px] font-semibold text-slate-700 dark:text-slate-200"
                          >
                            {acc.name} ↗
                          </a>
                        );
                      })}
                    </div>
                  )}
                </div>

                {stockApiResults.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                      <span className="font-semibold">Výsledky z účtu ({stockApiResults.length})</span>
                      <button
                        type="button"
                        onClick={() => setStockApiResults([])}
                        className="underline cursor-pointer"
                      >
                        Skrýt
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {stockApiResults.map((photo) => (
                        <button
                          key={photo.id}
                          type="button"
                          onClick={() => addImageFromDataUrl(photo.url)}
                          className="group relative overflow-hidden rounded-xl border border-indigo-200 dark:border-indigo-800 bg-slate-100 aspect-[4/3] cursor-pointer"
                          title={`Vložit: ${photo.title}`}
                        >
                          <img src={photo.thumb} alt={photo.title} className="h-full w-full object-cover group-hover:scale-105 transition-transform" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const q = stockQuery.trim();
                    if (!q) return;
                    if (/^https?:\/\//i.test(q)) {
                      addImageFromDataUrl(q);
                      setStockQuery('');
                      return;
                    }
                    const seed = encodeURIComponent(q.toLowerCase().replace(/\s+/g, '-'));
                    addImageFromDataUrl(`https://picsum.photos/seed/${seed}/1200/800`);
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    value={stockQuery}
                    onChange={(e) => setStockQuery(e.target.value)}
                    placeholder="Téma nebo URL obrázku…"
                    className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1.5 text-xs font-medium cursor-pointer shrink-0"
                  >
                    Vložit
                  </button>
                </form>

                <div className="flex flex-wrap gap-1">
                  {STOCK_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setStockCategory(cat.id)}
                      className={`rounded-full px-2.5 py-1 text-[10px] font-semibold cursor-pointer transition-colors ${
                        stockCategory === cat.id
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {STOCK_PHOTOS.filter((p) => {
                    const matchCat = stockCategory === 'all' || p.category === stockCategory;
                    const matchQ = !stockQuery.trim() || p.title.toLowerCase().includes(stockQuery.trim().toLowerCase());
                    return matchCat && matchQ;
                  }).map((photo) => (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => addImageFromDataUrl(photo.url)}
                      className="group relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 aspect-[4/3] cursor-pointer"
                      title={`Vložit: ${photo.title}`}
                    >
                      <img
                        src={photo.thumb}
                        alt={photo.title}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform group-hover:scale-105"
                      />
                      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-1 text-[10px] font-medium text-white truncate text-left">
                        {photo.title}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-slate-400 text-center">
                  Bezplatné fotografie (Picsum / Unsplash) s podporou ořezu a filtrů.
                </p>
              </div>
            )}

            {leftTab === 'magic' && (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 p-3 space-y-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-indigo-900 dark:text-indigo-200">
                    <Sparkles className="h-4 w-4 text-indigo-600" />
                    Slovní zadání pro AI
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      runAiPromptCommand();
                    }}
                    className="space-y-2"
                  >
                    <textarea
                      rows={2}
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder="např. odstraň bílé pozadí, zvyš kontrast a vycentruj"
                      className="w-full rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="submit"
                      disabled={aiPromptBusy || !aiPrompt.trim()}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-3 py-1.5 font-medium cursor-pointer"
                    >
                      {aiPromptBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" />
                      )}
                      {aiPromptBusy ? 'AI pracuje…' : 'Provést úpravu'}
                    </button>
                  </form>
                  {aiFeedback && (
                    <div
                      role="status"
                      aria-live="polite"
                      className={`rounded-lg px-2.5 py-2 text-[11px] flex items-start gap-2 border ${
                        aiFeedback.kind === 'working'
                          ? 'bg-indigo-100/80 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200'
                          : aiFeedback.kind === 'ok'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                          : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                      }`}
                    >
                      {aiFeedback.kind === 'working' && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 mt-0.5" />
                      )}
                      {aiFeedback.kind === 'ok' && (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      )}
                      {aiFeedback.kind === 'err' && (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      )}
                      <span>{aiFeedback.text}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {[
                      'odstraň pozadí a vycentruj',
                      'černobílé, vyšší kontrast',
                      'rozmaž a ztlum na 60 %',
                    ].map((presetCmd) => (
                      <button
                        key={presetCmd}
                        type="button"
                        onClick={() => runAiPromptCommand(presetCmd)}
                        className="rounded-full bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 text-[10px] text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 cursor-pointer"
                      >
                        {presetCmd}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-slate-500">
                    {isImageSelected
                      ? 'Aktivní obrázek je vybraný.'
                      : 'Tip: pro filtry a pozadí nejprve klikni na obrázek na plátně.'}
                  </p>
                </div>

                {/* AI Generování nového obrázku (s internetem & API klíčem) */}
                <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <ImageIcon className="h-3.5 w-3.5 text-indigo-600" />
                    AI generování obrázku
                  </h2>
                  <form onSubmit={handleGenerateAiImage} className="space-y-1.5">
                    <textarea
                      rows={2}
                      value={aiGenPrompt}
                      onChange={(e) => setAiGenPrompt(e.target.value)}
                      placeholder="např. moderní minimalistický banner pro technickou firmu, modrá barva"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={aiGenBusy || !aiGenPrompt.trim()}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 disabled:opacity-50 text-white px-3 py-1.5 font-medium cursor-pointer"
                    >
                      {aiGenBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      {aiGenBusy ? 'Generuji obrázek…' : 'Vygenerovat AI obrázek'}
                    </button>
                  </form>
                </div>

                {/* Odstranění pozadí */}
                <div className="space-y-2">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Odstranit pozadí
                  </h2>
                  <button
                    type="button"
                    disabled={bgEraseBusy}
                    onClick={runSmartBackgroundErase}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 disabled:opacity-60 text-white px-3 py-2 font-medium cursor-pointer shadow-xs"
                  >
                    <Eraser className="h-4 w-4" />
                    {bgEraseBusy ? 'Odstraňuji pozadí…' : 'Background Erase (chytré)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => runMagicWandRemoveColor(true)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-indigo-300 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/30 hover:bg-indigo-100/70 text-indigo-700 dark:text-indigo-300 px-3 py-1.5 font-medium cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Rychlá k. hůlka (celý obrázek)
                  </button>
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="color"
                      value={wandTargetColor}
                      onChange={(e) => setWandTargetColor(e.target.value)}
                      className="h-7 w-9 rounded cursor-pointer bg-transparent border-0"
                      title="Barva k odstranění"
                    />
                    <button
                      type="button"
                      onClick={() => runMagicWandRemoveColor(false)}
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-medium hover:border-indigo-400 cursor-pointer"
                    >
                      Odstranit tuto barvu
                    </button>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      Tolerance kouzelné hůlky: {wandTolerance}
                    </label>
                    <input
                      type="range"
                      min={10}
                      max={120}
                      value={wandTolerance}
                      onChange={(e) => setWandTolerance(Number(e.target.value))}
                      className="w-full"
                    />
                  </div>
                </div>

                {/* AI Filtry */}
                <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    AI úpravy a filtry
                  </h2>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button type="button" onClick={() => applyImageFilter('enhance')} className="rounded-lg border border-indigo-300 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/30 px-2 py-2 font-medium text-indigo-700 dark:text-indigo-300 cursor-pointer">
                      Auto vylepšit
                    </button>
                    <button type="button" onClick={() => applyImageFilter('grayscale')} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 cursor-pointer">
                      Černobílé
                    </button>
                    <button type="button" onClick={() => applyImageFilter('contrast')} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 cursor-pointer">
                      Vyšší kontrast
                    </button>
                    <button type="button" onClick={() => applyImageFilter('sepia')} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 cursor-pointer">
                      Sépie
                    </button>
                    <button type="button" onClick={() => applyImageFilter('blur')} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 cursor-pointer">
                      Rozmazat
                    </button>
                    <button type="button" onClick={() => applyImageFilter('invert')} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 cursor-pointer">
                      Invertovat
                    </button>
                    <button type="button" onClick={() => applyImageFilter('pixelate')} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 cursor-pointer">
                      Pixelovat
                    </button>
                    <button type="button" onClick={() => applyImageFilter('sharpen')} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 cursor-pointer">
                      Doostřit
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => applyImageFilter('reset')}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Obnovit originál
                  </button>
                </div>

                {/* Spojování více obrázků (AI Koláž / Merge) */}
                <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Combine className="h-3.5 w-3.5 text-indigo-600" />
                    Spojit více obrázků (AI)
                  </h2>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button type="button" onClick={() => mergeImagesLayout('row')} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 hover:border-indigo-400 cursor-pointer">
                      Vedle sebe
                    </button>
                    <button type="button" onClick={() => mergeImagesLayout('column')} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 hover:border-indigo-400 cursor-pointer">
                      Pod sebe
                    </button>
                    <button type="button" onClick={() => mergeImagesLayout('grid')} className="inline-flex items-center justify-center gap-1 rounded-lg border border-indigo-300 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 px-2 py-2 font-medium cursor-pointer">
                      <LayoutGrid className="h-3.5 w-3.5" />
                      Koláž
                    </button>
                    <button type="button" onClick={() => mergeImagesLayout('blend')} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 hover:border-indigo-400 cursor-pointer">
                      Prolnout
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={flattenAllImagesToOne}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white px-3 py-2 font-medium cursor-pointer"
                  >
                    <Combine className="h-3.5 w-3.5" />
                    Sloučit do 1 obrázku
                  </button>
                </div>

                {/* Pokročilé úpravy barev a tvaru obrázku */}
                <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <SunMedium className="h-3.5 w-3.5" />
                    Pokročilé úpravy
                  </h2>
                  <div className="space-y-1.5">
                    <label className="block text-[10px] text-slate-500">Jas: {Math.round(imgBrightness * 100)} %</label>
                    <input
                      type="range"
                      min={-0.5}
                      max={0.5}
                      step={0.05}
                      value={imgBrightness}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setImgBrightness(v);
                        applyColorAdjustments(v, imgContrast, imgSaturation);
                      }}
                      className="w-full"
                    />
                    <label className="block text-[10px] text-slate-500">Kontrast: {Math.round(imgContrast * 100)} %</label>
                    <input
                      type="range"
                      min={-0.5}
                      max={0.8}
                      step={0.05}
                      value={imgContrast}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setImgContrast(v);
                        applyColorAdjustments(imgBrightness, v, imgSaturation);
                      }}
                      className="w-full"
                    />
                    <label className="block text-[10px] text-slate-500">Sytost: {Math.round(imgSaturation * 100)} %</label>
                    <input
                      type="range"
                      min={-1}
                      max={1}
                      step={0.05}
                      value={imgSaturation}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setImgSaturation(v);
                        applyColorAdjustments(imgBrightness, imgContrast, v);
                      }}
                      className="w-full"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1 pt-1">
                    <button type="button" onClick={() => applyImageMask('rounded')} title="Zaoblené rohy" className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 text-[10px] cursor-pointer">
                      <SquareRoundCorner className="h-3.5 w-3.5" /> Rohy
                    </button>
                    <button type="button" onClick={() => applyImageMask('circle')} title="Kruhový výřez" className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 text-[10px] cursor-pointer">
                      <CircleDot className="h-3.5 w-3.5" /> Kruh
                    </button>
                    <button type="button" onClick={toggleImageShadow} title="Stín pod obrázkem" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 text-[10px] cursor-pointer">
                      Stín
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    <button type="button" onClick={() => transformActiveImage('flipX')} title="Překlopit vodorovně" className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 cursor-pointer">
                      <FlipHorizontal2 className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={() => transformActiveImage('flipY')} title="Překlopit svisle" className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 cursor-pointer">
                      <FlipVertical2 className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={() => transformActiveImage('rot90')} title="Otočit o 90°" className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 cursor-pointer">
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Kouzelné rozvržení */}
                <div className="space-y-1.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Kouzelné rozvržení
                  </h2>
                  <button
                    type="button"
                    onClick={centerActiveObject}
                    className="w-full inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 cursor-pointer"
                  >
                    <AlignHorizontalJustifyCenter className="h-3.5 w-3.5 text-blue-600" />
                    Vycentrovat objekt
                  </button>
                  <button
                    type="button"
                    onClick={fitActiveImageToCanvas}
                    className="w-full inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 cursor-pointer"
                  >
                    <Maximize2 className="h-3.5 w-3.5 text-blue-600" />
                    Roztáhnout jako pozadí
                  </button>
                  <button
                    type="button"
                    onClick={addSmartHeadline}
                    className="w-full inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                    Navrhnout firemní slogan
                  </button>
                </div>
              </div>
            )}

            {leftTab === 'elements' && (
              <>
                <div className="space-y-2">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Type className="h-3.5 w-3.5" /> Text
                  </h2>
                  <button type="button" onClick={() => addText('h1')} className="w-full text-left rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base font-bold hover:border-blue-400 cursor-pointer">
                    + Nadpis
                  </button>
                  <button type="button" onClick={() => addText('h2')} className="w-full text-left rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-semibold hover:border-blue-400 cursor-pointer">
                    + Podnadpis
                  </button>
                  <button type="button" onClick={() => addText('body')} className="w-full text-left rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs hover:border-blue-400 cursor-pointer">
                    + Běžný text
                  </button>
                </div>

                <div className="space-y-2">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Tvary</h2>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button type="button" onClick={() => addShape('rect')} title="Obdélník" className="flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 hover:border-blue-400 cursor-pointer">
                      <Square className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => addShape('circle')} title="Kruh" className="flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 hover:border-blue-400 cursor-pointer">
                      <Circle className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => addShape('triangle')} title="Trojúhelník" className="flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 hover:border-blue-400 cursor-pointer">
                      <Triangle className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => addShape('rounded')} className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-2 text-xs hover:border-blue-400 cursor-pointer">
                      Zaoblená karta
                    </button>
                    <button type="button" onClick={() => addShape('line')} title="Čára" className="flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 hover:border-blue-400 cursor-pointer">
                      <Minus className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Obrázky</h2>
                  <button
                    type="button"
                    onClick={openNasImagePicker}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 text-xs font-medium cursor-pointer"
                  >
                    <HardDrive className="h-4 w-4" />
                    Vložit obrázek z NAS
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:border-blue-400 cursor-pointer"
                  >
                    <ImagePlus className="h-4 w-4" />
                    Nahrát z počítače
                  </button>
                  <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleLocalImage(e.target.files?.[0])} />
                </div>
              </>
            )}

            {leftTab === 'style' && (
              <div className="space-y-5 text-xs">
                <div>
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Barva vybraného objektu
                  </h2>
                  <div className="flex flex-wrap gap-1.5">
                    {SWATCHES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          setSelectedColor(c);
                          updateSelected('fill', c);
                        }}
                        style={{ backgroundColor: c }}
                        className="h-6 w-6 rounded-full border border-slate-300 dark:border-slate-600 cursor-pointer"
                      />
                    ))}
                    <input
                      type="color"
                      value={selectedColor}
                      onChange={(e) => {
                        setSelectedColor(e.target.value);
                        updateSelected('fill', e.target.value);
                      }}
                      className="h-6 w-8 cursor-pointer bg-transparent"
                    />
                  </div>
                </div>

                {hasSelection && (
                  <>
                    <div>
                      <label className="block text-slate-500 mb-1">
                        Průhlednost: {Math.round(selectedOpacity * 100)} %
                      </label>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={selectedOpacity}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setSelectedOpacity(v);
                          updateSelected('opacity', v);
                        }}
                        className="w-full"
                      />
                    </div>

                    {isTextSelected && (
                      <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                        <div>
                          <label className="block text-slate-500 mb-1">Písmo</label>
                          <select
                            value={selectedFont}
                            onChange={(e) => {
                              setSelectedFont(e.target.value);
                              updateSelected('fontFamily', e.target.value);
                            }}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5"
                          >
                            {FONTS.map((f) => (
                              <option key={f.value} value={f.value}>
                                {f.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-slate-500 mb-1">Velikost písma: {selectedFontSize} px</label>
                          <input
                            type="range"
                            min={12}
                            max={140}
                            value={selectedFontSize}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setSelectedFontSize(v);
                              updateSelected('fontSize', v);
                            }}
                            className="w-full"
                          />
                        </div>
                        <div className="flex gap-1">
                          <button type="button" onClick={() => toggleTextStyle('bold')} className="p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"><Bold className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => toggleTextStyle('italic')} className="p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"><Italic className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => updateSelected('textAlign', 'left')} className="p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"><AlignLeft className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => updateSelected('textAlign', 'center')} className="p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"><AlignCenter className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => updateSelected('textAlign', 'right')} className="p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"><AlignRight className="h-3.5 w-3.5" /></button>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <button type="button" onClick={() => moveLayer('up')} title="Nahoru" className="p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => moveLayer('down')} title="Dolů" className="p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"><ArrowDown className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={duplicateSelected} title="Duplikovat" className="p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"><Copy className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={deleteSelected} title="Smazat" className="p-1.5 rounded border border-red-200 dark:border-red-900 text-red-500 bg-white dark:bg-slate-900 cursor-pointer ml-auto"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Pozadí plátna
                  </h2>
                  <div className="flex flex-wrap gap-1.5">
                    {SWATCHES.map((c) => (
                      <button
                        key={`bg-${c}`}
                        type="button"
                        onClick={() => changeBg(c)}
                        style={{ backgroundColor: c }}
                        className={`h-5 w-5 rounded border cursor-pointer ${
                          bgColor === c ? 'ring-2 ring-blue-500 border-blue-600' : 'border-slate-300 dark:border-slate-600'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}

            {leftTab === 'layers' && (
              <div className="space-y-4">
                {hasSelection && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/50 p-3 space-y-2.5 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Prolnutí vrstvy (Blend Mode)
                      </label>
                      <select
                        value={selectedBlendMode}
                        onChange={(e) => applyBlendMode(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                      >
                        <option value="source-over">Normální</option>
                        <option value="multiply">Násobit / Ztmavit</option>
                        <option value="screen">Závoj / Zesvětlit</option>
                        <option value="overlay">Překrýt</option>
                        <option value="soft-light">Měkké světlo</option>
                        <option value="hard-light">Tvrdé světlo</option>
                        <option value="darken">Tmavší</option>
                        <option value="lighten">Světlejší</option>
                        <option value="difference">Rozdíl</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-500 mb-1">
                        Průhlednost: {Math.round(selectedOpacity * 100)} %
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={selectedOpacity}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setSelectedOpacity(v);
                          updateSelected('opacity', v);
                        }}
                        className="w-full accent-indigo-600"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => moveLayer('up')}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 font-medium hover:bg-slate-100 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                        Výš
                      </button>
                      <button
                        type="button"
                        onClick={() => moveLayer('down')}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 font-medium hover:bg-slate-100 cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                        Níž
                      </button>
                    </div>
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                      <label className="flex items-center justify-between gap-2 cursor-pointer font-semibold text-slate-600 dark:text-slate-300">
                        <span>Stín objektu</span>
                        <input
                          type="checkbox"
                          checked={shadowEnabled}
                          onChange={(e) => applyShadowToActive(e.target.checked)}
                        />
                      </label>
                      {shadowEnabled && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-500">Barva stínu</span>
                            <input
                              type="color"
                              value={shadowColor}
                              onChange={(e) => {
                                setShadowColor(e.target.value);
                                applyShadowToActive(true, e.target.value, shadowBlur, shadowOffsetX, shadowOffsetY);
                              }}
                              className="h-6 w-8 rounded border-0 bg-transparent cursor-pointer"
                            />
                          </div>
                          <label className="block text-[11px] text-slate-500">
                            Rozmazání: {shadowBlur} px
                            <input
                              type="range"
                              min={0}
                              max={80}
                              value={shadowBlur}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                setShadowBlur(v);
                                applyShadowToActive(true, shadowColor, v, shadowOffsetX, shadowOffsetY);
                              }}
                              className="w-full accent-indigo-600"
                            />
                          </label>
                          <label className="block text-[11px] text-slate-500">
                            Posun X: {shadowOffsetX} px
                            <input
                              type="range"
                              min={-40}
                              max={40}
                              value={shadowOffsetX}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                setShadowOffsetX(v);
                                applyShadowToActive(true, shadowColor, shadowBlur, v, shadowOffsetY);
                              }}
                              className="w-full accent-indigo-600"
                            />
                          </label>
                          <label className="block text-[11px] text-slate-500">
                            Posun Y: {shadowOffsetY} px
                            <input
                              type="range"
                              min={-40}
                              max={40}
                              value={shadowOffsetY}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                setShadowOffsetY(v);
                                applyShadowToActive(true, shadowColor, shadowBlur, shadowOffsetX, v);
                              }}
                              className="w-full accent-indigo-600"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {layers.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">
                    Na plátně zatím nejsou žádné vrstvy.
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {layers.map((l) => (
                      <li
                        key={l.index}
                        className={`flex items-center gap-1 rounded-lg border px-1.5 py-1 transition-colors ${
                          l.active
                            ? 'border-indigo-300 bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-950/60'
                            : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            selectLayer(l.index);
                            const obj = fabricRef.current?.getObjects()[l.index];
                            if (obj) {
                              setSelectedBlendMode((obj.globalCompositeOperation as string) || 'source-over');
                              setSelectedOpacity(typeof obj.opacity === 'number' ? obj.opacity : 1);
                              setShadowEnabled(Boolean(obj.shadow));
                            }
                          }}
                          className={`flex-1 min-w-0 text-left px-1.5 py-1 text-xs truncate cursor-pointer ${
                            l.active ? 'font-semibold text-indigo-700 dark:text-indigo-300' : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {l.label}
                        </button>
                        <button
                          type="button"
                          onClick={() => moveLayerByIndex(l.index, 'up')}
                          className="p-1 rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                          title="Posunout vrstvu nahoru"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveLayerByIndex(l.index, 'down')}
                          className="p-1 rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                          title="Posunout vrstvu dolů"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteLayerByIndex(l.index)}
                          className="p-1 rounded text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          title="Smazat vrstvu"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </aside>
        )}

        {/* Canvas Viewport + Modern Tool Dock + Multi-page strip */}
        <div className="flex-1 min-w-0 flex flex-col bg-slate-200/80 dark:bg-slate-950">
          {/* Modern floating-style tool bar */}
          <div className="shrink-0 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => (toolMode === 'crop' ? cancelCrop() : setToolMode('select'))}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  toolMode === 'select'
                    ? 'bg-slate-900 text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title="Režim výběru"
              >
                <MousePointer2 className="h-3.5 w-3.5" />
                Výběr
              </button>
              <button
                type="button"
                onClick={() => {
                  if (toolMode === 'crop') cancelCrop();
                  setToolMode(toolMode === 'draw' ? 'select' : 'draw');
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  toolMode === 'draw'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title="Kreslení štětcem"
              >
                <Brush className="h-3.5 w-3.5" />
                Štětec
              </button>
              <button
                type="button"
                onClick={() => (toolMode === 'crop' ? cancelCrop() : startCropMode(cropAspect))}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  toolMode === 'crop'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title="Oříznout vybraný obrázek"
              >
                <Crop className="h-3.5 w-3.5" />
                Ořez
              </button>
              <button
                type="button"
                disabled={bgEraseBusy}
                onClick={runSmartBackgroundErase}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-50 cursor-pointer"
                title="Chytré odstranění pozadí z okrajů"
              >
                <Eraser className="h-3.5 w-3.5" />
                {bgEraseBusy ? 'Mažu pozadí…' : 'Pozadí pryč'}
              </button>

              {toolMode === 'draw' && (
                <div className="flex items-center gap-2 ml-2 pl-2 border-l border-slate-200 dark:border-slate-700">
                  <input
                    type="color"
                    value={brushColor}
                    onChange={(e) => setBrushColor(e.target.value)}
                    className="h-6 w-7 rounded cursor-pointer border-0 bg-transparent"
                    title="Barva štětce"
                  />
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                    {brushSize} px
                    <input
                      type="range"
                      min={1}
                      max={40}
                      value={brushSize}
                      onChange={(e) => setBrushSize(Number(e.target.value))}
                      className="w-20"
                    />
                  </label>
                </div>
              )}

              {toolMode === 'crop' && (
                <div className="flex flex-wrap items-center gap-1.5 ml-2 pl-2 border-l border-slate-200 dark:border-slate-700">
                  {(['free', '1:1', '4:3', '16:9'] as const).map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => startCropMode(a)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer ${
                        cropAspect === a
                          ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                          : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {a === 'free' ? 'Volný' : a}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={applyCrop}
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Použít ořez
                  </button>
                  <button
                    type="button"
                    onClick={cancelCrop}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    Zrušit
                  </button>
                </div>
              )}
            </div>

            {hasSelection && toolMode === 'select' && (
              <div className="flex items-center gap-1">
                {isImageSelected && (
                  <>
                    <button
                      type="button"
                      onClick={() => transformActiveImage('rot90')}
                      className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title="Otočit o 90°"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => transformActiveImage('flipX')}
                      className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title="Překlopit vodorovně"
                    >
                      <FlipHorizontal2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => transformActiveImage('flipY')}
                      className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title="Překlopit svisle"
                    >
                      <FlipVertical2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={toggleImageShadow}
                  className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  title="Přidat / odebrat stín objektu"
                >
                  Stín
                </button>
                <button
                  type="button"
                  onClick={centerActiveObject}
                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  title="Vycentrovat"
                >
                  <AlignHorizontalJustifyCenter className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={duplicateSelected}
                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  title="Duplikovat"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={deleteSelected}
                  className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  title="Smazat"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="relative flex-1 overflow-auto flex flex-col items-center justify-center gap-4 p-6">
            {(aiPromptBusy || aiGenBusy) && (
              <div
                role="status"
                aria-live="polite"
                className="fixed sm:absolute top-4 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2 rounded-full bg-indigo-600 text-white px-4 py-2 text-xs font-medium shadow-lg"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {aiGenBusy ? 'AI generuje nový obrázek…' : 'AI upravuje obrázek…'}
              </div>
            )}
            <div style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }} className="shadow-2xl ring-1 ring-black/10">
              <canvas ref={setCanvasEl} />
            </div>
            <button
              type="button"
              onClick={addNewPage}
              className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-slate-400/70 dark:border-slate-600 bg-white/70 dark:bg-slate-900/70 hover:bg-white dark:hover:bg-slate-900 px-5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 shadow-xs cursor-pointer transition-colors"
            >
              <Plus className="h-4 w-4" />
              Přidat stránku
            </button>
          </div>

          <div className="shrink-0 h-12 px-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto">
              {pages.map((p, idx) => (
                <div
                  key={p.id}
                  className={`shrink-0 inline-flex items-center rounded-lg overflow-hidden border transition-colors ${
                    p.id === activePageId
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => switchPage(p.id)}
                    className="px-2.5 py-1 text-xs font-medium cursor-pointer"
                  >
                    {idx + 1}. {p.name}
                  </button>
                  {pages.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deletePageById(p.id)}
                      className={`pr-1.5 py-1 opacity-70 hover:opacity-100 cursor-pointer`}
                      title="Smazat stránku"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={duplicateActivePage}
                className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                title="Duplikovat aktivní stránku"
              >
                <Copy className="h-3 w-3" />
                Duplikovat
              </button>
              <button
                type="button"
                onClick={addNewPage}
                className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-indigo-500 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Přidat stránku
              </button>
            </div>
            <div className="hidden sm:flex items-center gap-2 shrink-0 text-xs text-slate-500">
              <input
                type="range"
                aria-label="Přiblížení plátna"
                min={0.25}
                max={1.5}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="w-28 accent-indigo-600"
              />
              <span className="w-10 text-right font-semibold tabular-nums">{Math.round(zoom * 100)} %</span>
            </div>
          </div>
        </div>
      </div>

      {/* Dialog: Open .studio.json from NAS */}
      <dialog
        ref={nasOpenDialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold">Otevřít projekt z NAS</h2>
          <button type="button" onClick={() => nasOpenDialogRef.current?.close()} className="cursor-pointer"><X className="h-4 w-4" /></button>
        </div>
        {nasFiles.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">V kořeni úložiště zatím není žádný uložený `.studio.json` projekt.</p>
        ) : (
          <ul className="space-y-1.5 max-h-72 overflow-y-auto">
            {nasFiles.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => loadNasProject(f)}
                  className="w-full text-left rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs hover:border-blue-400 cursor-pointer"
                >
                  {f.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </dialog>

      {/* Dialog: Insert image from NAS */}
      <dialog
        ref={nasImgDialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold">Vložit obrázek z NAS</h2>
          <button type="button" onClick={() => nasImgDialogRef.current?.close()} className="cursor-pointer"><X className="h-4 w-4" /></button>
        </div>
        {nasFiles.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">V úložišti zatím nejsou žádné obrázky (.png, .jpg, .webp, .svg).</p>
        ) : (
          <ul className="space-y-1.5 max-h-72 overflow-y-auto">
            {nasFiles.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => insertNasImage(f)}
                  className="w-full text-left rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs hover:border-blue-400 cursor-pointer"
                >
                  {f.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </dialog>

      {/* Dialog: Pokročilý tisk a export */}
      <dialog
        ref={exportDialogRef}
        onClick={(e) => {
          if (e.target === e.currentTarget) exportDialogRef.current?.close();
        }}
        className="fixed inset-0 m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-2xl backdrop:bg-slate-900/50 backdrop:backdrop-blur-[2px]"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Printer className="h-5 w-5 text-indigo-600" />
            Tisk a pokročilý export
          </h2>
          <button type="button" onClick={() => exportDialogRef.current?.close()} className="cursor-pointer text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1.5">Formát výstupu</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'print', label: 'Tisk / PDF' },
                  { id: 'png', label: 'PNG' },
                  { id: 'jpeg', label: 'JPG' },
                  { id: 'webp', label: 'WebP' },
                  { id: 'svg', label: 'SVG (vektor)' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setExportFormat(f.id)}
                  className={`rounded-lg border px-2.5 py-2 font-semibold cursor-pointer transition-colors ${
                    exportFormat === f.id
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {exportFormat !== 'svg' && (
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1.5">Rozlišení (DPI)</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { s: 1, label: 'Web (72 DPI)' },
                    { s: 2, label: 'Standard (150)' },
                    { s: 3, label: 'Tisk (300 DPI)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.s}
                    type="button"
                    onClick={() => setExportScale(opt.s)}
                    className={`rounded-lg border px-2 py-2 font-medium cursor-pointer ${
                      exportScale === opt.s
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {(exportFormat === 'jpeg' || exportFormat === 'webp') && (
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Kvalita komprese: {Math.round(exportQuality * 100)} %
              </label>
              <input
                type="range"
                min={0.6}
                max={1}
                step={0.02}
                value={exportQuality}
                onChange={(e) => setExportQuality(Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>
          )}

          {(exportFormat === 'png' || exportFormat === 'webp') && (
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={exportTransparent}
                onChange={(e) => setExportTransparent(e.target.checked)}
              />
              <span>Průhledné pozadí (bez barvy plátna)</span>
            </label>
          )}

          {exportFormat === 'print' && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 p-3">
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Rozsah stránek</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPrintScope('current')}
                    className={`flex-1 rounded-lg border py-1.5 font-medium cursor-pointer ${
                      printScope === 'current'
                        ? 'border-indigo-600 bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    Aktuální stránka
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintScope('all')}
                    className={`flex-1 rounded-lg border py-1.5 font-medium cursor-pointer ${
                      printScope === 'all'
                        ? 'border-indigo-600 bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    Všechny ({pages.length})
                  </button>
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printCropMarks}
                  onChange={(e) => setPrintCropMarks(e.target.checked)}
                />
                <span>Ořezové značky a spadávka pro tiskárnu</span>
              </label>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => exportDialogRef.current?.close()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={executeAdvancedExport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white px-4 py-2 font-semibold cursor-pointer"
            >
              {exportFormat === 'print' ? <Printer className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
              {exportFormat === 'print' ? 'Otevřít tisk / PDF' : 'Exportovat'}
            </button>
          </div>
        </div>
      </dialog>
    </AppShell>
  );
}
