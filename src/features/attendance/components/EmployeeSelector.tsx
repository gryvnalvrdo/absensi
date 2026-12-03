'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronDown, Search, UserCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { EmployeePublic } from '@/types/attendance';

interface EmployeeSelectorProps {
  employees: EmployeePublic[];
  selectedEmployee: EmployeePublic | null;
  onSelect: (employee: EmployeePublic | null) => void;
  disabled?: boolean;
}

export function EmployeeSelector({
  employees,
  selectedEmployee,
  onSelect,
  disabled = false,
}: EmployeeSelectorProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [isListOpen, setIsListOpen] = useState(!selectedEmployee);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (emp) =>
        emp.full_name.toLowerCase().includes(q) ||
        emp.position.toLowerCase().includes(q)
    );
  }, [employees, searchQuery]);

  if (selectedEmployee && !isListOpen) {
    return (
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-indigo-700">
                Identitas Terpilih
              </p>
              <h2 className="text-base font-bold text-slate-900">
                {selectedEmployee.full_name}
              </h2>
              <p className="text-sm text-slate-600">
                {selectedEmployee.position}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => {
              setIsListOpen(true);
              setSearchQuery('');
            }}
            className="shrink-0 bg-white text-xs"
          >
            Ganti Nama
            <ChevronDown className="ml-1 h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Langkah 1 — Pilih Nama Anda
          </h2>
          <p className="text-xs text-slate-500">
            Ketik nama untuk mencari dari daftar anggota aktif
          </p>
        </div>
        {selectedEmployee && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setIsListOpen(false)}
            className="h-8 px-2 text-xs text-slate-500"
          >
            <X className="mr-1 h-3.5 w-3.5" />
            Tutup
          </Button>
        )}
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari nama Anda atau jabatan..."
          disabled={disabled}
          className="h-11 pl-9 text-base"
        />
      </div>

      <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
        {employees.length === 0 ? (
          <p className="rounded-lg bg-slate-50 p-3 text-center text-xs text-slate-500">
            Belum ada anggota aktif. Admin perlu menambahkan data anggota
            terlebih dahulu.
          </p>
        ) : filteredEmployees.length === 0 ? (
          <p className="rounded-lg bg-slate-50 p-3 text-center text-xs text-slate-500">
            Nama &ldquo;{searchQuery}&rdquo; tidak ditemukan. Periksa ejaan atau
            hubungi Admin.
          </p>
        ) : (
          filteredEmployees.map((emp) => {
            const isSelected = selectedEmployee?.id === emp.id;
            return (
              <button
                key={emp.id}
                type="button"
                disabled={disabled}
                onClick={() => {
                  onSelect(emp);
                  setIsListOpen(false);
                }}
                className={`flex min-h-12 w-full items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-950'
                    : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50 active:bg-slate-100'
                }`}
              >
                <div>
                  <p className="text-sm font-semibold">{emp.full_name}</p>
                  <p className="text-xs text-slate-500">{emp.position}</p>
                </div>
                {isSelected && (
                  <Check className="h-4 w-4 shrink-0 text-indigo-600" />
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
