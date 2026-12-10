import { useId, useState, type ChangeEvent, type ClipboardEvent, type DragEvent } from 'react';
import { ClipboardPaste, Upload, X } from 'lucide-react';
import { readBrowserFileAsText } from '../../fileReader';
import {
  DOSING_MODE_LABELS,
  type DosingMode,
  type ParsedTabularData,
  type SubjectOption,
  type TabularColumnMapping,
} from '../../../pk';
import { formatNumericValue } from '../../format';

export interface ActiveTabularImport {
  readonly table: ParsedTabularData;
  readonly mapping: TabularColumnMapping;
  readonly availableSubjects: readonly SubjectOption[];
  readonly selectedSubjectId: string | null;
  readonly importedRowCount: number;
  readonly skippedRowCount: number;
  readonly warnings: readonly string[];
  readonly detectedDosingMode?: DosingMode;
  readonly importedDoseCount?: number;
  readonly steadyStateInterval?: number | null;
}

export interface TabularImportController {
  readonly activeImport: ActiveTabularImport | null;
  readonly onImportRawText: (rawText: string, sourceName?: string) => void;
  readonly onUpdateMapping: (patch: Partial<TabularColumnMapping>) => void;
  readonly onSelectSubjectId: (subjectId: string) => void;
  readonly onDismissImport: () => void;
}

export interface TabularImportPanelProps {
  readonly mode: 'file' | 'paste';
  readonly controller: TabularImportController;
  readonly pasteText: string;
  readonly onPasteTextChange: (value: string) => void;
}

interface MappingFieldConfig {
  readonly key: keyof TabularColumnMapping;
  readonly label: string;
  readonly ariaLabel: string;
  readonly emptyOptionLabel: string;
}

const MAPPING_FIELDS: readonly MappingFieldConfig[] = [
  {
    key: 'timeColumn',
    label: 'Time column',
    ariaLabel: 'Time column',
    emptyOptionLabel: 'Unmapped',
  },
  {
    key: 'concColumn',
    label: 'Concentration column',
    ariaLabel: 'Concentration column',
    emptyOptionLabel: 'Unmapped',
  },
  {
    key: 'idColumn',
    label: 'Subject ID column (optional)',
    ariaLabel: 'Subject ID column',
    emptyOptionLabel: 'None (single subject)',
  },
  {
    key: 'doseColumn',
    label: 'Dose / AMT column (optional)',
    ariaLabel: 'Dose column',
    emptyOptionLabel: 'None (enter manually)',
  },
];

const NONMEM_SCHEDULE_FIELDS: readonly MappingFieldConfig[] = [
  {
    key: 'iiColumn',
    label: 'Dosing Interval / II (optional)',
    ariaLabel: 'Dosing Interval column',
    emptyOptionLabel: 'None',
  },
  {
    key: 'addlColumn',
    label: 'Additional Doses / ADDL (optional)',
    ariaLabel: 'Additional Doses column',
    emptyOptionLabel: 'None',
  },
  {
    key: 'ssColumn',
    label: 'Steady-State / SS (optional)',
    ariaLabel: 'Steady-State column',
    emptyOptionLabel: 'None',
  },
];

const DELIMITER_LABELS: Readonly<Record<ParsedTabularData['delimiter'], string>> = {
  ',': 'Comma-delimited (CSV)',
  '\t': 'Tab-delimited (TSV / Spreadsheet)',
  ';': 'Semicolon-delimited',
};

function parseColumnIndex(value: string): number | null {
  if (value === '') {
    return null;
  }
  const idx = Number(value);
  return Number.isInteger(idx) && idx >= 0 ? idx : null;
}

export function TabularImportPanel({
  mode,
  controller,
  pasteText,
  onPasteTextChange,
}: TabularImportPanelProps) {
  const {
    activeImport,
    onImportRawText,
    onUpdateMapping,
    onSelectSubjectId,
    onDismissImport,
  } = controller;
  const fileInputId = useId();
  const pasteInputId = useId();
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) {
      return;
    }
    try {
      setUploadError(null);
      const text = await readBrowserFileAsText(file);
      onImportRawText(text, file.name);
    } catch {
      setUploadError(`Could not read "${file.name}".`);
    }
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    void handleFiles(event.target.files);
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    void handleFiles(event.dataTransfer.files);
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = event.clipboardData?.getData('text/plain') ?? '';
    if (pasted.trim() !== '') {
      event.preventDefault();
      onPasteTextChange(pasted);
      setUploadError(null);
      onImportRawText(pasted, 'Spreadsheet paste');
    }
  };

  const handleImportPasteClick = () => {
    if (pasteText.trim() === '') {
      return;
    }
    setUploadError(null);
    onImportRawText(pasteText, 'Spreadsheet paste');
  };

  const hasMultipleSubjects = (activeImport?.availableSubjects.length ?? 0) > 1;

  return (
    <div className="pk-obs-mode-content">
      {mode === 'file' ? (
        <div
          data-testid="csv-dropzone"
          className={isDragging ? 'pk-dropzone pk-dropzone-active' : 'pk-dropzone'}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <Upload
            size={18}
            strokeWidth={2}
            className="text-[var(--md-sys-color-primary)]"
            aria-hidden="true"
          />
          <p className="pk-dropzone-title">Drop CSV or TSV file here</p>
          <p className="pk-dropzone-hint">
            Multi-subject, NONMEM (AMT/II/ADDL/SS), BLQ, &lt;LLOQ, &lt;0.1, 0
          </p>
          <span className="pk-file-upload-control">
            <label htmlFor={fileInputId} className="md-btn md-btn-tonal md-btn-sm pk-file-trigger">
              Upload CSV file
            </label>
            <input
              id={fileInputId}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
              className="pk-sr-only"
              aria-label="Upload CSV file"
              onChange={handleFileInputChange}
            />
          </span>
        </div>
      ) : (
        <div className="pk-paste-box">
          <label htmlFor={pasteInputId} className="md-field-label flex items-center gap-1.5">
            <ClipboardPaste size={13} aria-hidden="true" />
            Paste spreadsheet data (Excel / Google Sheets)
          </label>
          <textarea
            id={pasteInputId}
            className="md-textarea"
            rows={5}
            value={pasteText}
            onChange={(event) => onPasteTextChange(event.target.value)}
            onPaste={handlePaste}
            placeholder={'Time\tConc\n0\tBLQ\n1\t14.2\n4\t7.8'}
          />
          <div className="pk-paste-actions">
            <button
              type="button"
              className="md-btn md-btn-outlined md-btn-sm"
              onClick={handleImportPasteClick}
              disabled={pasteText.trim() === ''}
            >
              Parse pasted table
            </button>
          </div>
        </div>
      )}

      {uploadError && (
        <p className="pk-import-warning" role="alert">
          {uploadError}
        </p>
      )}

      {activeImport && (
        <div className="pk-mapping-panel" data-testid="tabular-mapping-panel">
          <div className="pk-mapping-meta">
            <strong>{activeImport.table.sourceName ?? 'Imported table'}</strong>
            <span className="pk-meta-pill">
              {DELIMITER_LABELS[activeImport.table.delimiter]}
            </span>
            <span className="pk-meta-pill pk-meta-pill-auto">
              {activeImport.importedRowCount} Observation
              {activeImport.importedRowCount === 1 ? '' : 's'} loaded
            </span>
            {activeImport.detectedDosingMode && activeImport.detectedDosingMode !== 'single' && (
              <span className="pk-meta-pill pk-meta-pill-auto" data-testid="import-dosing-mode-pill">
                {activeImport.detectedDosingMode === 'dosing-history'
                  ? `Dosing History · ${activeImport.importedDoseCount ?? 0} doses`
                  : `${DOSING_MODE_LABELS['steady-state-interval']}${
                      activeImport.steadyStateInterval !== null &&
                      activeImport.steadyStateInterval !== undefined
                        ? ` · τ = ${formatNumericValue(activeImport.steadyStateInterval)}`
                        : ''
                    }`}
              </span>
            )}
            <button
              type="button"
              className="md-btn md-btn-text md-btn-sm pk-mapping-clear"
              onClick={onDismissImport}
            >
              <X size={14} aria-hidden="true" />
              Clear import
            </button>
          </div>

          {activeImport.availableSubjects.length > 0 && (
            <div
              className={
                hasMultipleSubjects
                  ? 'pk-subject-filter pk-subject-filter-multi'
                  : 'pk-subject-filter'
              }
            >
              <label className="md-field">
                <span className="md-field-label">
                  Subject ID filter ({activeImport.availableSubjects.length} subject
                  {activeImport.availableSubjects.length === 1 ? '' : 's'} detected)
                </span>
                <select
                  className="md-select"
                  aria-label="Subject ID filter"
                  value={activeImport.selectedSubjectId ?? ''}
                  onChange={(event) => onSelectSubjectId(event.target.value)}
                >
                  {activeImport.availableSubjects.map((subject) => (
                    <option key={subject.id} value={subject.id}>
                      {subject.id} ({subject.rowCount} rows)
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <div className="pk-mapping-grid">
            {[
              ...MAPPING_FIELDS,
              ...(activeImport.mapping.iiColumn !== undefined ||
              activeImport.mapping.addlColumn !== undefined ||
              activeImport.mapping.ssColumn !== undefined
                ? NONMEM_SCHEDULE_FIELDS
                : []),
            ].map((field) => {
              const currentValue = activeImport.mapping[field.key] ?? null;
              return (
                <label key={field.key} className="md-field">
                  <span className="md-field-label">{field.label}</span>
                  <select
                    className="md-select"
                    aria-label={field.ariaLabel}
                    value={currentValue !== null ? String(currentValue) : ''}
                    onChange={(event) =>
                      onUpdateMapping({ [field.key]: parseColumnIndex(event.target.value) })
                    }
                  >
                    <option value="">{field.emptyOptionLabel}</option>
                    {activeImport.table.headers.map((header, idx) => (
                      <option key={`${header}-${idx}`} value={String(idx)}>
                        {header}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>

          {activeImport.warnings.length > 0 && (
            <div className="pk-import-warning" role="status">
              {activeImport.skippedRowCount > 0
                ? `Skipped ${activeImport.skippedRowCount} non-observation row${activeImport.skippedRowCount === 1 ? '' : 's'}: `
                : ''}
              {activeImport.warnings.slice(0, 3).join(' ')}
              {activeImport.warnings.length > 3
                ? ` (+${activeImport.warnings.length - 3} more)`
                : ''}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
