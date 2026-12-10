"use client";

// A large "Add photos" / "Add videos" button in place of the browser's small "Choose files"
// control, which was easy to miss on a phone.
//
// It also closes the on-screen keyboard as the finger lands: on phones (iPhones especially),
// tapping a file input while a text box still has the keyboard up can just close the
// keyboard without opening the gallery — so people had to tap again, or press something
// else first, before their photos would open.
//
// The chosen files are copied out and the input is cleared, so picking the same file again
// (after removing it) still works.
export function FilePickButton({
  accept,
  multiple = true,
  capture,
  disabled,
  label,
  icon,
  onFiles,
}: {
  accept: string;
  multiple?: boolean;
  capture?: "environment" | "user";
  disabled?: boolean;
  label: string;
  icon: "photo" | "video" | "camera";
  onFiles: (files: File[]) => void;
}) {
  return (
    <label
      onPointerDown={() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement && active !== document.body) active.blur();
      }}
      className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line px-4 py-3 text-sm font-medium focus-within:border-clay sm:w-auto ${
        disabled ? "pointer-events-none opacity-50" : "cursor-pointer hover:border-clay"
      }`}
    >
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        capture={capture}
        disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) onFiles(files);
        }}
        className="sr-only"
      />
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5 shrink-0 text-clay" aria-hidden>
        {icon === "video" ? (
          <>
            <rect x="3" y="6" width="13" height="12" rx="2" />
            <path d="m16 10 5-3v10l-5-3" />
          </>
        ) : icon === "camera" ? (
          <>
            <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
            <circle cx="12" cy="13" r="3.5" />
          </>
        ) : (
          <>
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="9" cy="10" r="2" />
            <path d="m21 16-5-5-9 9" />
          </>
        )}
      </svg>
      {label}
    </label>
  );
}
