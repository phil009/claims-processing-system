import { ALLOWED_MIME_TYPES } from "@/lib/validation/files";

interface FileFieldProps {
  label: string;
  name: string;
  required?: boolean;
  error?: string;
}

export function FileField({ label, name, required = false, error }: FileFieldProps) {
  return (
    <div className="space-y-1">
      <label htmlFor={name} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      <input
        id={name}
        name={name}
        type="file"
        required={required}
        accept={ALLOWED_MIME_TYPES.join(",")}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${name}-error` : `${name}-hint`}
        className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:font-medium file:text-brand-700"
      />
      {error ? (
        <p id={`${name}-error`} className="text-sm text-red-700">
          {error}
        </p>
      ) : (
        <p id={`${name}-hint`} className="text-xs text-slate-500">
          PDF, JPEG or PNG, up to 5 MB.
        </p>
      )}
    </div>
  );
}
