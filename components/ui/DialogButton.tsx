"use client";

import { useRef } from "react";
import { X } from "lucide-react";

export function DialogButton({
  label,
  title,
  children,
  variante = "btn-primary",
  small = false,
}: {
  label: React.ReactNode;
  title: string;
  children: React.ReactNode;
  variante?: string;
  small?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={`btn ${variante} ${small ? "btn-sm" : ""}`} onClick={() => ref.current?.showModal()}>
        {label}
      </button>
      <dialog
        ref={ref}
        className="modal"
        onClick={(e) => {
          if (e.target === ref.current) ref.current?.close();
        }}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-base font-bold">{title}</h2>
          <button type="button" className="btn btn-sm" style={{ width: 30, padding: 0 }} onClick={() => ref.current?.close()} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>
        <div className="overflow-y-auto p-5" style={{ maxHeight: "calc(92dvh - 72px)" }}>{children}</div>
      </dialog>
    </>
  );
}
