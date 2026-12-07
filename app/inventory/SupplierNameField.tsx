"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { foldSupplierName } from "@/modules/catalog/supplier";

export function SupplierNameField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [names, setNames] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    let current = true;
    fetch("/api/suppliers")
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json();
        if (current && Array.isArray(data.names)) setNames(data.names);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);

  const matches = useMemo(() => {
    const term = foldSupplierName(value);
    const list = term ? names.filter((name) => foldSupplierName(name).includes(term)) : names;
    return list.slice(0, 8);
  }, [names, value]);

  useEffect(() => {
    setActive(0);
  }, [value]);

  function choose(name: string) {
    onChange(name);
    setOpen(false);
  }

  function addName() {
    const typed = value.trim().replace(/\s+/g, " ");
    if (typed.length < 2) {
      toast.error("Informe o nome do fornecedor");
      return;
    }
    const existing = names.find((name) => foldSupplierName(name) === foldSupplierName(typed));
    if (existing) {
      onChange(existing);
      setOpen(false);
      return;
    }
    setNames((current) => [...current, typed].sort((a, b) => a.localeCompare(b, "pt-BR")));
    onChange(typed);
    setOpen(false);
    toast.success("Fornecedor incluído na lista");
  }

  return (
    <div className="relative flex gap-2">
      <input
        type="text"
        autoComplete="off"
        placeholder="Digite para buscar"
        className="min-w-0 flex-1 rounded-2xl border-2 border-transparent bg-gray-50 p-4 font-bold text-gray-700 shadow-inner outline-none transition-all focus:border-blue-500 focus:bg-white"
        value={value}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setActive((current) => Math.min(current + 1, Math.max(matches.length - 1, 0)));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((current) => Math.max(current - 1, 0));
          } else if (event.key === "Enter" && open && matches[active]) {
            event.preventDefault();
            choose(matches[active]);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={addName}
        className="flex w-14 shrink-0 items-center justify-center rounded-2xl bg-blue-600 text-white"
        aria-label="Incluir fornecedor"
      >
        <Plus size={20} />
      </button>
      {open && matches.length > 0 && (
        <ul className="absolute top-full right-16 left-0 z-20 mt-1 max-h-56 overflow-auto rounded-2xl border border-gray-100 bg-white shadow-lg">
          {matches.map((name, index) => (
            <li key={name}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(name)}
                className={`w-full px-4 py-3 text-left text-sm font-bold ${
                  index === active ? "bg-blue-50 text-blue-700" : "text-gray-700"
                }`}
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
