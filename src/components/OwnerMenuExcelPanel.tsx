import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  Save,
  Trash2,
  Upload,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  Copy,
  X,
} from 'lucide-react';
import {
  compressMenuImageFile,
  CustomMenuItemRecord,
  deleteCustomMenuItem,
  fetchCustomMenuItems,
  saveCustomMenuItemsBatch,
} from '../services/customMenuService';

interface ExcelMenuRow {
  rowKey: string;
  id: string;
  category: string;
  name: string;
  halfPrice: string;
  mediumPrice: string;
  fullPrice: string;
  description: string;
  imageUrl: string;
  isSaved: boolean;
  isDirty: boolean;
}

const SUGGESTED_CATEGORIES = [
  'Pizza',
  'Coffee',
  'Shakes',
  'Lassi',
  'Sweet',
  'Chinese',
  'Noodles',
  'Chat',
  'Burger',
  'Sandwich',
  'Pasta',
  'Drinks',
];

function createEmptyRow(): ExcelMenuRow {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  return {
    rowKey: `row-${suffix}`,
    id: `custom-${suffix}`,
    category: '',
    name: '',
    halfPrice: '',
    mediumPrice: '',
    fullPrice: '',
    description: '',
    imageUrl: '',
    isSaved: false,
    isDirty: false,
  };
}

function recordToRow(rec: CustomMenuItemRecord): ExcelMenuRow {
  return {
    rowKey: `saved-${rec.id}`,
    id: rec.id,
    category: rec.category || '',
    name: rec.name || '',
    halfPrice: rec.halfPrice ? String(rec.halfPrice) : '',
    mediumPrice: rec.mediumPrice ? String(rec.mediumPrice) : '',
    fullPrice: rec.fullPrice ? String(rec.fullPrice) : '',
    description: String(rec.notes || rec.description || ''),
    imageUrl: String(rec.imageUrl || ''),
    isSaved: true,
    isDirty: false,
  };
}

export const OwnerMenuExcelPanel: React.FC = () => {
  const [rows, setRows] = useState<ExcelMenuRow[]>([createEmptyRow(), createEmptyRow(), createEmptyRow()]);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [uploadingRowKey, setUploadingRowKey] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mergeSavedRecordsIntoRows = useCallback((records: CustomMenuItemRecord[]) => {
    const nextSavedIds = new Set(records.map((r) => r.id));
    setSavedIds(nextSavedIds);

    setRows((prevRows) => {
      // Keep any unsaved / edited draft rows untouched, replace/append saved ones cleanly
      const draftRows = prevRows.filter((r) => !nextSavedIds.has(r.id) && !r.isSaved);
      const editedSavedMap = new Map(
        prevRows.filter((r) => r.isSaved && r.isDirty).map((r) => [r.id, r])
      );

      const savedRows = records.map((rec) => editedSavedMap.get(rec.id) || recordToRow(rec));
      const combined = [...draftRows, ...savedRows];
      if (combined.length === 0) {
        return [createEmptyRow(), createEmptyRow()];
      }
      return combined;
    });
  }, []);

  useEffect(() => {
    let active = true;
    fetchCustomMenuItems().then((loaded) => {
      if (active && loaded.length > 0) {
        mergeSavedRecordsIntoRows(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, [mergeSavedRecordsIntoRows]);

  const updateCell = (rowKey: string, field: keyof ExcelMenuRow, value: string) => {
    setRows((prev) =>
      prev.map((row) =>
        row.rowKey === rowKey ? { ...row, [field]: value, isDirty: true } : row
      )
    );
    setErrorMessage(null);
  };

  const handleAddRows = (count: number) => {
    const extra = Array.from({ length: count }, () => createEmptyRow());
    setRows((prev) => [...extra, ...prev]);
  };

  const handleDuplicateRow = (source: ExcelMenuRow) => {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const cloned: ExcelMenuRow = {
      ...source,
      rowKey: `row-${suffix}`,
      id: `custom-${suffix}`,
      name: source.name ? `${source.name} Copy` : '',
      isSaved: false,
      isDirty: true,
    };
    setRows((prev) => [cloned, ...prev]);
  };

  const handleImageUpload = async (rowKey: string, file?: File | null) => {
    if (!file) return;
    setUploadingRowKey(rowKey);
    setErrorMessage(null);
    try {
      const compressedDataUrl = await compressMenuImageFile(file);
      updateCell(rowKey, 'imageUrl', compressedDataUrl);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Image upload failed. Please try another photo.');
    } finally {
      setUploadingRowKey(null);
    }
  };

  const validateRow = (row: ExcelMenuRow): string | null => {
    const hasAnyContent =
      row.category.trim() ||
      row.name.trim() ||
      row.halfPrice.trim() ||
      row.mediumPrice.trim() ||
      row.fullPrice.trim() ||
      row.description.trim() ||
      row.imageUrl.trim();
    if (!hasAnyContent) return null;

    if (!row.category.trim()) {
      return `"${row.name || 'Row'}" ke liye Category box fill karein.`;
    }
    if (!row.name.trim()) {
      return `"${row.category}" category me Item Name box fill karein.`;
    }
    if (!row.halfPrice.trim() && !row.mediumPrice.trim() && !row.fullPrice.trim()) {
      return `"${row.name}" ke liye kam se kam ek price (Half, Medium ya Full) daalein.`;
    }
    return null;
  };

  const handleSaveRows = async (targetRows: ExcelMenuRow[]) => {
    setErrorMessage(null);
    setStatusMessage(null);

    const nonEmptyRows = targetRows.filter(
      (r) =>
        r.category.trim() ||
        r.name.trim() ||
        r.halfPrice.trim() ||
        r.mediumPrice.trim() ||
        r.fullPrice.trim() ||
        r.description.trim() ||
        r.imageUrl.trim()
    );

    if (nonEmptyRows.length === 0) {
      setErrorMessage('Save karne se pehle kam se kam ek row me Category, Item Name aur Price daalein.');
      return;
    }

    for (const row of nonEmptyRows) {
      const err = validateRow(row);
      if (err) {
        setErrorMessage(err);
        return;
      }
    }

    setIsSaving(true);
    try {
      const savedRecords = await saveCustomMenuItemsBatch(
        nonEmptyRows.map((r) => ({
          id: r.id,
          category: r.category,
          name: r.name,
          halfPrice: r.halfPrice,
          mediumPrice: r.mediumPrice,
          fullPrice: r.fullPrice,
          description: r.description,
          imageUrl: r.imageUrl,
        })),
        null,
        false
      );

      const nextSavedIds = new Set(savedRecords.map((s) => s.id));
      setSavedIds(nextSavedIds);
      setRows((prev) => {
        const untouchedEmpty = prev.filter(
          (r) =>
            !r.category.trim() &&
            !r.name.trim() &&
            !r.halfPrice.trim() &&
            !r.mediumPrice.trim() &&
            !r.fullPrice.trim()
        );
        const savedAsRows = savedRecords.map(recordToRow);
        return [createEmptyRow(), ...savedAsRows, ...untouchedEmpty.slice(0, 1)];
      });

      setStatusMessage(
        `${nonEmptyRows.length} item(s) live website aur MongoDB me save ho gaye!`
      );
    } catch (err: any) {
      setErrorMessage(err?.message || 'Items save karne me problem aayi.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveRow = async (row: ExcelMenuRow) => {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!savedIds.has(row.id) && !row.isSaved) {
      setRows((prev) => {
        const next = prev.filter((r) => r.rowKey !== row.rowKey);
        return next.length > 0 ? next : [createEmptyRow()];
      });
      return;
    }

    setDeletingId(row.id);
    try {
      const updated = await deleteCustomMenuItem(row.id, false);
      setSavedIds(new Set(updated.map((u) => u.id)));
      setRows((prev) => {
        const next = prev.filter((r) => r.id !== row.id);
        return next.length > 0 ? next : [createEmptyRow()];
      });
      setStatusMessage(`Item "${row.name}" menu se delete ho gaya.`);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Item delete nahi ho saka.');
    } finally {
      setDeletingId(null);
    }
  };

  const dirtyOrDraftCount = rows.filter(
    (r) =>
      (r.category.trim() || r.name.trim()) &&
      (!r.isSaved || r.isDirty)
  ).length;

  return (
    <section
      aria-label="Owner Excel Menu Sheet Panel"
      className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-2xs"
    >
      {/* Datalist for fast Excel category autocomplete */}
      <datalist id="cafe-excel-categories">
        {SUGGESTED_CATEGORIES.map((cat) => (
          <option key={cat} value={cat} />
        ))}
      </datalist>

      {/* Excel Panel Header & Controls */}
      <div className="p-4 sm:p-5 border-b border-stone-200 bg-stone-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-stone-900">
              Excel Menu Sheet · Naye Items Add Karein
            </h3>
            <p className="text-xs text-stone-600 mt-0.5">
              Har box me <strong>1. Category</strong>, <strong>2. Item Name</strong>,{' '}
              <strong>3. Price (Half / Medium / Full)</strong>, <strong>4. Description</strong> aur{' '}
              <strong>5. Image Upload</strong> bharein — save karte hi customer menu me live dikhega.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleAddRows(1)}
            className="min-h-[38px] px-3 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Row</span>
          </button>

          <button
            type="button"
            onClick={() => handleAddRows(5)}
            className="min-h-[38px] px-3 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+5 Rows</span>
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => handleSaveRows(rows)}
            className="min-h-[38px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 shadow-2xs"
          >
            <Save className="w-3.5 h-3.5" />
            <span>
              {isSaving
                ? 'Saving...'
                : dirtyOrDraftCount > 0
                ? `Save All (${dirtyOrDraftCount})`
                : 'Save Sheet'}
            </span>
          </button>
        </div>
      </div>

      {/* Feedback Alerts */}
      {errorMessage && (
        <div className="mx-4 sm:mx-5 mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2 text-xs font-medium text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-rose-700 hover:text-rose-900 font-bold cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {statusMessage && (
        <div className="mx-4 sm:mx-5 mt-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs font-medium text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-emerald-700 hover:text-emerald-900 font-bold cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* DESKTOP EXCEL SPREADSHEET GRID */}
      <div className="hidden lg:block p-4 sm:p-5 overflow-x-auto">
        <div className="border border-stone-300 rounded-xl overflow-hidden bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="bg-stone-100 border-b border-stone-300 text-[11px] font-bold text-stone-700 uppercase tracking-wider">
                <th className="py-2.5 px-2.5 border-r border-stone-300 text-center w-10">#</th>
                <th className="py-2.5 px-3 border-r border-stone-300 min-w-[140px]">
                  1. Category
                </th>
                <th className="py-2.5 px-3 border-r border-stone-300 min-w-[170px]">
                  2. Item Name
                </th>
                <th className="py-2.5 px-2.5 border-r border-stone-300 w-24 text-center bg-emerald-50/70">
                  3a. Half ₹
                </th>
                <th className="py-2.5 px-2.5 border-r border-stone-300 w-24 text-center bg-amber-50/70">
                  3b. Medium ₹
                </th>
                <th className="py-2.5 px-2.5 border-r border-stone-300 w-24 text-center bg-rose-50/70">
                  3c. Full ₹
                </th>
                <th className="py-2.5 px-3 border-r border-stone-300 min-w-[200px]">
                  4. Description
                </th>
                <th className="py-2.5 px-3 border-r border-stone-300 min-w-[165px]">
                  5. Image Upload
                </th>
                <th className="py-2.5 px-2.5 text-center w-28">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-300">
              {rows.map((row, idx) => {
                const isUploading = uploadingRowKey === row.rowKey;
                const isDeleting = deletingId === row.id;
                return (
                  <tr
                    key={row.rowKey}
                    className={`transition-colors ${
                      row.isSaved && !row.isDirty
                        ? 'bg-emerald-50/20 hover:bg-emerald-50/40'
                        : 'bg-white hover:bg-stone-50/70'
                    }`}
                  >
                    {/* Excel Row Index */}
                    <td className="border-r border-stone-300 bg-stone-50 text-center font-mono font-bold text-stone-500 py-2 px-2 select-none">
                      <div>{idx + 1}</div>
                      {row.isSaved && !row.isDirty && (
                        <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 mt-1" title="Saved live" />
                      )}
                      {row.isDirty && (
                        <span className="inline-block w-2 h-2 rounded-full bg-amber-500 mt-1" title="Unsaved changes" />
                      )}
                    </td>

                    {/* 1. Category Cell */}
                    <td className="border-r border-stone-300 p-1.5 align-middle">
                      <input
                        type="text"
                        list="cafe-excel-categories"
                        value={row.category}
                        onChange={(e) => updateCell(row.rowKey, 'category', e.target.value)}
                        placeholder="e.g. Pizza"
                        className="w-full h-9 px-2.5 rounded-md border border-stone-200 bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-xs font-semibold text-stone-900 placeholder:text-stone-400 focus:outline-none"
                      />
                    </td>

                    {/* 2. Item Name Cell */}
                    <td className="border-r border-stone-300 p-1.5 align-middle">
                      <input
                        type="text"
                        value={row.name}
                        onChange={(e) => updateCell(row.rowKey, 'name', e.target.value)}
                        placeholder="e.g. Paneer Pizza"
                        className="w-full h-9 px-2.5 rounded-md border border-stone-200 bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-xs font-semibold text-stone-900 placeholder:text-stone-400 focus:outline-none"
                      />
                    </td>

                    {/* 3a. Half Price Cell */}
                    <td className="border-r border-stone-300 p-1.5 align-middle bg-emerald-50/20">
                      <input
                        type="number"
                        min="0"
                        inputMode="numeric"
                        value={row.halfPrice}
                        onChange={(e) => updateCell(row.rowKey, 'halfPrice', e.target.value)}
                        placeholder="Half ₹"
                        className="w-full h-9 px-2 rounded-md border border-stone-200 bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-xs font-mono font-bold text-stone-900 text-center placeholder:text-stone-400 focus:outline-none"
                      />
                    </td>

                    {/* 3b. Medium Price Cell */}
                    <td className="border-r border-stone-300 p-1.5 align-middle bg-amber-50/20">
                      <input
                        type="number"
                        min="0"
                        inputMode="numeric"
                        value={row.mediumPrice}
                        onChange={(e) => updateCell(row.rowKey, 'mediumPrice', e.target.value)}
                        placeholder="Med ₹"
                        className="w-full h-9 px-2 rounded-md border border-stone-200 bg-white focus:border-amber-600 focus:ring-2 focus:ring-amber-500/20 text-xs font-mono font-bold text-stone-900 text-center placeholder:text-stone-400 focus:outline-none"
                      />
                    </td>

                    {/* 3c. Full Price Cell */}
                    <td className="border-r border-stone-300 p-1.5 align-middle bg-rose-50/20">
                      <input
                        type="number"
                        min="0"
                        inputMode="numeric"
                        value={row.fullPrice}
                        onChange={(e) => updateCell(row.rowKey, 'fullPrice', e.target.value)}
                        placeholder="Full ₹"
                        className="w-full h-9 px-2 rounded-md border border-stone-200 bg-white focus:border-rose-600 focus:ring-2 focus:ring-rose-500/20 text-xs font-mono font-bold text-stone-900 text-center placeholder:text-stone-400 focus:outline-none"
                      />
                    </td>

                    {/* 4. Description Cell */}
                    <td className="border-r border-stone-300 p-1.5 align-middle">
                      <input
                        type="text"
                        value={row.description}
                        onChange={(e) => updateCell(row.rowKey, 'description', e.target.value)}
                        placeholder="Dish description / notes..."
                        className="w-full h-9 px-2.5 rounded-md border border-stone-200 bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-xs text-stone-800 placeholder:text-stone-400 focus:outline-none"
                      />
                    </td>

                    {/* 5. Image Upload Cell */}
                    <td className="border-r border-stone-300 p-1.5 align-middle">
                      <div className="flex items-center gap-2">
                        {row.imageUrl ? (
                          <div className="relative w-9 h-9 rounded-md overflow-hidden border border-stone-200 shrink-0 bg-stone-100">
                            <img
                              src={row.imageUrl}
                              alt={row.name || 'Item preview'}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ) : (
                          <div className="w-9 h-9 rounded-md border border-dashed border-stone-300 bg-stone-50 flex items-center justify-center shrink-0 text-stone-400">
                            <ImageIcon className="w-4 h-4" />
                          </div>
                        )}

                        <label className="flex-1 min-w-0 h-9 px-2.5 rounded-md border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700 text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors">
                          <Upload className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {isUploading
                              ? 'Loading...'
                              : row.imageUrl
                              ? 'Change'
                              : 'Upload'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              void handleImageUpload(row.rowKey, file);
                              e.target.value = '';
                            }}
                          />
                        </label>

                        {row.imageUrl && (
                          <button
                            type="button"
                            onClick={() => updateCell(row.rowKey, 'imageUrl', '')}
                            className="p-1.5 rounded-md text-stone-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Remove photo"
                            aria-label="Remove photo"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>

                    {/* Row Actions */}
                    <td className="p-1.5 align-middle text-center">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveRows([row])}
                          className="h-8 px-2 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          title="Save this item"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateRow(row)}
                          className="h-8 w-8 rounded-md border border-stone-200 bg-white hover:bg-stone-100 text-stone-600 inline-flex items-center justify-center cursor-pointer"
                          title="Duplicate row"
                          aria-label="Duplicate row"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => handleRemoveRow(row)}
                          className="h-8 w-8 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                          title="Delete item"
                          aria-label="Delete item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* MOBILE / TABLET EXCEL BOXED CARDS */}
      <div className="lg:hidden p-4 space-y-4">
        {rows.map((row, idx) => {
          const isUploading = uploadingRowKey === row.rowKey;
          const isDeleting = deletingId === row.id;
          return (
            <div
              key={row.rowKey}
              className={`rounded-xl border p-3.5 space-y-3 ${
                row.isSaved && !row.isDirty
                  ? 'border-emerald-300 bg-emerald-50/20'
                  : 'border-stone-300 bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-stone-200">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-stone-900 text-white font-mono text-[11px] font-bold">
                    Row #{idx + 1}
                  </span>
                  {row.isSaved && !row.isDirty && (
                    <span className="text-[11px] font-bold text-emerald-700">Live Saved</span>
                  )}
                  {row.isDirty && (
                    <span className="text-[11px] font-bold text-amber-700">Unsaved</span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleSaveRows([row])}
                    className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => handleRemoveRow(row)}
                    className="min-h-[34px] min-w-[34px] rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                    aria-label="Delete row"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Box 1 & 2: Category & Item Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 uppercase mb-1">
                    1. Category *
                  </label>
                  <input
                    type="text"
                    list="cafe-excel-categories"
                    value={row.category}
                    onChange={(e) => updateCell(row.rowKey, 'category', e.target.value)}
                    placeholder="e.g. Pizza, Coffee"
                    className="w-full min-h-[40px] px-3 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 uppercase mb-1">
                    2. Item Name *
                  </label>
                  <input
                    type="text"
                    value={row.name}
                    onChange={(e) => updateCell(row.rowKey, 'name', e.target.value)}
                    placeholder="e.g. Cheese Margherita"
                    className="w-full min-h-[40px] px-3 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              {/* Box 3: Half, Medium, Full Price */}
              <div>
                <label className="block text-[11px] font-bold text-stone-600 uppercase mb-1">
                  3. Price Boxes (Half · Medium · Full) *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-emerald-50/50 border border-emerald-200 rounded-lg p-1.5">
                    <span className="block text-[10px] font-bold text-emerald-800 uppercase mb-0.5 text-center">
                      Half ₹
                    </span>
                    <input
                      type="number"
                      min="0"
                      inputMode="numeric"
                      value={row.halfPrice}
                      onChange={(e) => updateCell(row.rowKey, 'halfPrice', e.target.value)}
                      placeholder="0"
                      className="w-full h-9 px-2 rounded border border-stone-300 bg-white text-xs font-mono font-bold text-center text-stone-900 focus:outline-none"
                    />
                  </div>
                  <div className="bg-amber-50/50 border border-amber-200 rounded-lg p-1.5">
                    <span className="block text-[10px] font-bold text-amber-800 uppercase mb-0.5 text-center">
                      Medium ₹
                    </span>
                    <input
                      type="number"
                      min="0"
                      inputMode="numeric"
                      value={row.mediumPrice}
                      onChange={(e) => updateCell(row.rowKey, 'mediumPrice', e.target.value)}
                      placeholder="0"
                      className="w-full h-9 px-2 rounded border border-stone-300 bg-white text-xs font-mono font-bold text-center text-stone-900 focus:outline-none"
                    />
                  </div>
                  <div className="bg-rose-50/50 border border-rose-200 rounded-lg p-1.5">
                    <span className="block text-[10px] font-bold text-rose-800 uppercase mb-0.5 text-center">
                      Full ₹
                    </span>
                    <input
                      type="number"
                      min="0"
                      inputMode="numeric"
                      value={row.fullPrice}
                      onChange={(e) => updateCell(row.rowKey, 'fullPrice', e.target.value)}
                      placeholder="0"
                      className="w-full h-9 px-2 rounded border border-stone-300 bg-white text-xs font-mono font-bold text-center text-stone-900 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Box 4: Description */}
              <div>
                <label className="block text-[11px] font-bold text-stone-600 uppercase mb-1">
                  4. Description
                </label>
                <input
                  type="text"
                  value={row.description}
                  onChange={(e) => updateCell(row.rowKey, 'description', e.target.value)}
                  placeholder="Ingredients, taste, serving note..."
                  className="w-full min-h-[40px] px-3 rounded-lg border border-stone-300 bg-white text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>

              {/* Box 5: Image Upload */}
              <div>
                <label className="block text-[11px] font-bold text-stone-600 uppercase mb-1">
                  5. Image Upload
                </label>
                <div className="flex items-center gap-2.5">
                  {row.imageUrl ? (
                    <img
                      src={row.imageUrl}
                      alt={row.name || 'Preview'}
                      className="w-12 h-12 rounded-lg object-cover border border-stone-300 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg border border-dashed border-stone-300 bg-stone-50 flex items-center justify-center shrink-0 text-stone-400">
                      <ImageIcon className="w-5 h-5" />
                    </div>
                  )}

                  <label className="flex-1 min-h-[40px] px-3 py-2 rounded-lg border border-stone-300 bg-stone-50 hover:bg-stone-100 text-stone-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                    <Upload className="w-4 h-4" />
                    <span>
                      {isUploading
                        ? 'Uploading...'
                        : row.imageUrl
                        ? 'Change Photo'
                        : 'Upload Item Image'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        void handleImageUpload(row.rowKey, file);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  {row.imageUrl && (
                    <button
                      type="button"
                      onClick={() => updateCell(row.rowKey, 'imageUrl', '')}
                      className="min-h-[40px] px-3 rounded-lg border border-stone-200 bg-white text-stone-600 text-xs font-semibold cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default OwnerMenuExcelPanel;
