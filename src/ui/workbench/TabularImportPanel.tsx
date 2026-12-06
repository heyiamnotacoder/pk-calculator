import { useId, useState, type ChangeEvent, type ClipboardEvent, type DragEvent } from 'react';
import {
  type ParsedTabularData,
  type SubjectOption,
  type TabularColumnMapping,
} from '../../pk';

export interface ActiveTabularImport {
  readonly table: ParsedTabularData;
  readonly mapping: TabularColumnMapping;
  readonly availableSubjects: readonly SubjectOption[];
  readonly selectedSubjectId: string | null;
  readonly importedRowCount: number;
  readonly skippedRowCount: number;
  readonly warnings: readonly string[];
}

export interface TabularImportPanelProps {
  readonly activeImport: ActiveTabularImport | null;
  readonly onImportRawText: (rawText: string, sourceName?: string) => void;
  readonly onUpdateMapping: (patch: Partial<TabularColumnMapping>) => void;
  readonly onSelectSubjectId: (subjectId: string) => void;
  readonly onDismissImport: () => void;
}

const DELIMITER_LABELS: Readonly<Record<ParsedTabularData['delimiter'], string>> = {
  ',': 'Comma-delimited (CSV)',
  '\t': 'Tab-delimited (TSV / Spreadsheet)',
  ';': 'Semicolon-delimited',
};

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read uploaded file.'));
    reader.readAsText(file);
  });
}

function parseColumnIndex(value: string): number | null {
  if (value === '') {
    return null;
  }
  const idx = Number(value);
  return Number.isInteger(idx) && idx >= 0 ? idx : null;
}

export function TabularImportPanel({
  activeImport,
  onImportRawText,
  onUpdateMapping,
  onSelectSubjectId,
  onDismissImport,
}: TabularImportPanelProps) {
  const fileInputId = useId();
  const pasteInputId = useId();
  const [pasteText, setPasteText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) {
      return;
    }
    try {
      setUploadError(null);
      const text = await readFileAsText(file);
      onImportRawText(text, file.name);
    } catch {
      setUploadError(`Could not read "${file.name}".`);
    }
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    void handleFiles(event.target.files);
    // Allow re-uploading the same file name cleanly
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
      setPasteText(pasted);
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
    <div className="md-surface-card">
      <div className="pk-card-header">
        <div>
          <h2 className="pk-card-title">CSV Upload &amp; Spreadsheet Paste</h2>
          <p className="pk-card-description">
            Drop a CSV/TSV file or paste cells directly from Excel or Google Sheets. Columns and
            subject IDs are auto-detected and can be remapped below.
          </p>
        </div>
        {activeImport && (
          <button type="button" className="md-btn md-btn-text" onClick={onDismissImport}>
            Clear import
          </button>
        )}
      </div>

      <div className="pk-import-grid">
        <div
          className={isDragging ? 'pk-dropzone pk-dropzone-active' : 'pk-dropzone'}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <p className="pk-dropzone-title">Drop CSV or TSV file here</p>
          <p className="pk-dropzone-hint">Supports multi-subject tables, BLQ, &lt;LLOQ, &lt;0.1, 0</p>
          <label htmlFor={fileInputId} className="md-btn md-btn-tonal pk-file-trigger">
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
        </div>

        <div className="pk-paste-box">
          <label htmlFor={pasteInputId} className="md-field-label">
            Paste spreadsheet data (Excel / Google Sheets)
          </label>
          <textarea
            id={pasteInputId}
            className="md-textarea"
            rows={4}
            value={pasteText}
            onChange={(event) => setPasteText(event.target.value)}
            onPaste={handlePaste}
            placeholder={'Time\tConc\n0\tBLQ\n1\t14.2\n4\t7.8'}
          />
          <div className="pk-paste-actions">
            <button
              type="button"
              className="md-btn md-btn-outlined"
              onClick={handleImportPasteClick}
              disabled={pasteText.trim() === ''}
            >
              Parse pasted table
            </button>
          </div>
        </div>
      </div>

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
            <span className="pk-meta-pill">
              {activeImport.importedRowCount} Observation
              {activeImport.importedRowCount === 1 ? '' : 's'} loaded
            </span>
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
            <label className="md-field">
              <span className="md-field-label">Time column</span>
              <select
                className="md-select"
                aria-label="Time column"
                value={
                  activeImport.mapping.timeColumn !== null
                    ? String(activeImport.mapping.timeColumn)
                    : ''
                }
                onChange={(event) =>
                  onUpdateMapping({ timeColumn: parseColumnIndex(event.target.value) })
                }
              >
                <option value="">Unmapped</option>
                {activeImport.table.headers.map((header, idx) => (
                  <option key={`${header}-${idx}`} value={String(idx)}>
                    {header}
                  </option>
                ))}
              </select>
            </label>

            <label className="md-field">
              <span className="md-field-label">Concentration column</span>
              <select
                className="md-select"
                aria-label="Concentration column"
                value={
                  activeImport.mapping.concColumn !== null
                    ? String(activeImport.mapping.concColumn)
                    : ''
                }
                onChange={(event) =>
                  onUpdateMapping({ concColumn: parseColumnIndex(event.target.value) })
                }
              >
                <option value="">Unmapped</option>
                {activeImport.table.headers.map((header, idx) => (
                  <option key={`${header}-${idx}`} value={String(idx)}>
                    {header}
                  </option>
                ))}
              </select>
            </label>

            <label className="md-field">
              <span className="md-field-label">Subject ID column (optional)</span>
              <select
                className="md-select"
                aria-label="Subject ID column"
                value={
                  activeImport.mapping.idColumn !== null
                    ? String(activeImport.mapping.idColumn)
                    : ''
                }
                onChange={(event) =>
                  onUpdateMapping({ idColumn: parseColumnIndex(event.target.value) })
                }
              >
                <option value="">None (single subject)</option>
                {activeImport.table.headers.map((header, idx) => (
                  <option key={`${header}-${idx}`} value={String(idx)}>
                    {header}
                  </option>
                ))}
              </select>
            </label>

            <label className="md-field">
              <span className="md-field-label">Dose column (optional)</span>
              <select
                className="md-select"
                aria-label="Dose column"
                value={
                  activeImport.mapping.doseColumn !== null
                    ? String(activeImport.mapping.doseColumn)
                    : ''
                }
                onChange={(event) =>
                  onUpdateMapping({ doseColumn: parseColumnIndex(event.target.value) })
                }
              >
                <option value="">None (enter manually)</option>
                {activeImport.table.headers.map((header, idx) => (
                  <option key={`${header}-${idx}`} value={String(idx)}>
                    {header}
                  </option>
                ))}
              </select>
            </label>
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
