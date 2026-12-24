'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import * as fabric from 'fabric';
import type { FileItem } from '@superoffice/shared';
import { AppShell } from '@/components/AppShell';
import { API_URL, apiFetch } from '@/lib/api';
import { STUDIO_TEMPLATES, type StudioTemplateDef } from '@/lib/studioTemplates';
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
} from 'lucide-react';

interface Preset {
  id: string;
  label: string;
  width: number;
  height: number;
  bg: string;
}

const PRESETS: Preset[] = [
  { id: 'banner', label: 'Banner / Slide (1280×720)', width: 1280, height: 720, bg: '#0f172a' },
  { id: 'square', label: 'Sociální sítě (1080×1080)', width: 1080, height: 1080, bg: '#ffffff' },
  { id: 'flyer', label: 'Leták A4 (794×1123)', width: 794, height: 1123, bg: '#ffffff' },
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
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const fabricRef = useRef<fabric.Canvas | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nasOpenDialogRef = useRef<HTMLDialogElement>(null);
  const nasImgDialogRef = useRef<HTMLDialogElement>(null);

  const historyRef = useRef<string[]>([]);
  const historyIdxRef = useRef<number>(-1);
  const restoringRef = useRef(false);

  const [title, setTitle] = useState('Firemní grafika');
  const [preset, setPreset] = useState<Preset>(PRESETS[0]);
  const [bgColor, setBgColor] = useState(PRESETS[0].bg);
  const [zoom, setZoom] = useState(0.6);
  const [leftTab, setLeftTab] = useState<'templates' | 'elements' | 'magic' | 'style' | 'layers'>('templates');
  const [wandTolerance, setWandTolerance] = useState(45);
  const [wandTargetColor, setWandTargetColor] = useState('#ffffff');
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
    const img = await fabric.FabricImage.fromURL(dataUrl);
    const scale = Math.min((preset.width * 0.55) / (img.width || 1), (preset.height * 0.55) / (img.height || 1), 1);
    img.scale(scale);
    img.set({ left: 100, top: 100 });
    canvas.add(img);
    canvas.setActiveObject(img);
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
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

  function applyImageFilter(kind: 'enhance' | 'grayscale' | 'sepia' | 'contrast' | 'blur' | 'invert' | 'reset') {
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
    }
    img.applyFilters();
    canvas.renderAll();
    pushHistory(canvas);
    setStatus({ kind: 'ok', text: kind === 'reset' ? 'Filtry byly resetovány.' : 'AI efekt byl aplikován.' });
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

  function toggleImageShadow() {
    const canvas = fabricRef.current;
    const img = getActiveImage();
    if (!canvas || !img) return;
    if (img.shadow) {
      img.shadow = null;
      setAiFeedback({ kind: 'ok', text: 'Stín odebrán.' });
    } else {
      img.shadow = new fabric.Shadow({
        color: 'rgba(15, 23, 42, 0.35)',
        blur: 28,
        offsetX: 0,
        offsetY: 14,
      });
      setAiFeedback({ kind: 'ok', text: 'Přidán měkký stín.' });
    }
    canvas.renderAll();
    pushHistory(canvas);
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

  async function switchPage(nextPageId: string) {
    const canvas = fabricRef.current;
    if (!canvas || nextPageId === activePageId) return;
    const currentSnapshot = JSON.stringify(canvas.toJSON());
    const updated = pages.map((p) =>
      p.id === activePageId
        ? { ...p, json: currentSnapshot, width: canvas.width || p.width, height: canvas.height || p.height, bg: bgColor }
        : p
    );
    const target = updated.find((p) => p.id === nextPageId);
    if (!target) return;
    setPages(updated);
    setActivePageId(nextPageId);
    canvas.setDimensions({ width: target.width, height: target.height });
    canvas.backgroundColor = target.bg;
    setBgColor(target.bg);
    if (target.json) {
      await canvas.loadFromJSON(JSON.parse(target.json));
    } else {
      canvas.clear();
      canvas.backgroundColor = target.bg;
    }
    canvas.renderAll();
    syncLayers(canvas);
    pushHistory(canvas);
  }

  async function addNewPage() {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const currentSnapshot = JSON.stringify(canvas.toJSON());
    const newId = `page-${Date.now()}`;
    const newPage = {
      id: newId,
      name: `Stránka ${pages.length + 1}`,
      json: null,
      width: canvas.width || preset.width,
      height: canvas.height || preset.height,
      bg: bgColor,
    };
    setPages((prev) => [
      ...prev.map((p) =>
        p.id === activePageId
          ? { ...p, json: currentSnapshot, width: canvas.width || p.width, height: canvas.height || p.height, bg: bgColor }
          : p
      ),
      newPage,
    ]);
    setActivePageId(newId);
    canvas.clear();
    canvas.backgroundColor = bgColor;
    canvas.renderAll();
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

  return (
    <AppShell fullWidth>
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <input
            aria-label="Název návrhu"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-semibold w-48 sm:w-56"
          />
          <select
            aria-label="Formát plátna"
            value={preset.id}
            onChange={(e) => {
              const found = PRESETS.find((p) => p.id === e.target.value);
              if (found) applyPreset(found);
            }}
            className="hidden md:block rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={clearCanvas}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            title="Nové prázdné plátno"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            Nový
          </button>
          <button
            type="button"
            onClick={openNasProjectPicker}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Otevřít z NAS
          </button>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            <button
              type="button"
              disabled={!canUndo}
              onClick={() => restoreHistory(historyIdxRef.current - 1)}
              className="p-1.5 disabled:opacity-30 cursor-pointer"
              title="Zpět (Undo)"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={() => restoreHistory(historyIdxRef.current + 1)}
              className="p-1.5 border-l border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
              title="Znovu (Redo)"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Přiblížení"
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
          >
            <option value={0.35}>35 %</option>
            <option value={0.5}>50 %</option>
            <option value={0.6}>60 %</option>
            <option value={0.75}>75 %</option>
            <option value={1}>100 %</option>
          </select>

          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            PNG
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium cursor-pointer"
          >
            SVG
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSaveProjectToNas}
            className="inline-flex items-center gap-1 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 px-3 py-1.5 text-xs font-medium cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            Uložit projekt
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSavePngToNas}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-3 py-1.5 text-xs font-medium cursor-pointer"
          >
            <HardDrive className="h-3.5 w-3.5" />
            Uložit PNG na NAS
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

      {/* Full-width Studio Workspace */}
      <div className="flex flex-col lg:flex-row rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden h-[calc(100vh-118px)] min-h-[560px]">
        {/* Left Panel with Tabs */}
        <aside className="lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col bg-slate-50/70 dark:bg-slate-950/40">
          <div className="grid grid-cols-5 border-b border-slate-200 dark:border-slate-800 text-[10px] font-medium">
            <button
              type="button"
              onClick={() => setLeftTab('templates')}
              className={`py-2.5 flex flex-col items-center gap-0.5 cursor-pointer ${
                leftTab === 'templates'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 border-b-2 border-blue-600'
                  : 'text-slate-500'
              }`}
            >
              <LayoutTemplate className="h-3.5 w-3.5" />
              Šablony
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('elements')}
              className={`py-2.5 flex flex-col items-center gap-0.5 cursor-pointer ${
                leftTab === 'elements'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 border-b-2 border-blue-600'
                  : 'text-slate-500'
              }`}
            >
              <Type className="h-3.5 w-3.5" />
              Prvky
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('magic')}
              className={`py-2.5 flex flex-col items-center gap-0.5 cursor-pointer ${
                leftTab === 'magic'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 border-b-2 border-indigo-600'
                  : 'text-slate-500'
              }`}
            >
              <Wand2 className="h-3.5 w-3.5" />
              AI
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('style')}
              className={`py-2.5 flex flex-col items-center gap-0.5 cursor-pointer ${
                leftTab === 'style'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 border-b-2 border-blue-600'
                  : 'text-slate-500'
              }`}
            >
              <SunMedium className="h-3.5 w-3.5" />
              Styl
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('layers')}
              className={`py-2.5 flex flex-col items-center gap-0.5 cursor-pointer ${
                leftTab === 'layers'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 border-b-2 border-blue-600'
                  : 'text-slate-500'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              {layers.length}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {leftTab === 'templates' && (
              <div className="space-y-2.5">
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
                    onClick={() => runMagicWandRemoveColor(true)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-2 font-medium cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4" />
                    Auto odstranit pozadí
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
              <ul className="space-y-1">
                {layers.map((l) => (
                  <li key={l.index}>
                    <button
                      type="button"
                      onClick={() => selectLayer(l.index)}
                      className={`w-full text-left rounded-lg px-2.5 py-2 text-xs truncate cursor-pointer ${
                        l.active
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 font-semibold'
                          : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {l.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        {/* Canvas Viewport + Multi-page strip */}
        <div className="flex-1 min-w-0 flex flex-col bg-slate-200/80 dark:bg-slate-950">
          <div className="relative flex-1 overflow-auto flex items-center justify-center p-6">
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
          </div>

          <div className="shrink-0 h-11 px-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2 overflow-x-auto">
            {pages.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => switchPage(p.id)}
                className={`shrink-0 rounded-lg px-3 py-1 text-xs font-medium cursor-pointer ${
                  p.id === activePageId
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                {p.name}
              </button>
            ))}
            <button
              type="button"
              onClick={addNewPage}
              className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-blue-500 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Přidat stránku
            </button>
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
    </AppShell>
  );
}
