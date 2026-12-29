import { useState } from "react";
import { ChevronDown, Filter, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface FilterOptionItem {
  value: string;
  label: string;
}

export interface DepartmentOptionItem {
  id: string;
  name: string;
}

interface UserRoleDepartmentFilterProps {
  role: string;
  departmentId: string;
  onRoleChange: (role: string) => void;
  onDepartmentChange: (departmentId: string) => void;
  onClear: () => void;
  roleOptions: FilterOptionItem[];
  departments: DepartmentOptionItem[];
  align?: "start" | "center" | "end";
}

/**
 * Reusable Filter button with a Popover for filtering users/registrations by Role and Department.
 * Uses native <select> controls inside the Popover to avoid Radix Select body scroll-lock layout shifts.
 */
export function UserRoleDepartmentFilter({
  role,
  departmentId,
  onRoleChange,
  onDepartmentChange,
  onClear,
  roleOptions,
  departments,
  align = "end",
}: UserRoleDepartmentFilterProps) {
  const [open, setOpen] = useState(false);

  const activeCount = (role ? 1 : 0) + (departmentId ? 1 : 0);

  return (
    <Popover open={open} onOpenChange={setOpen} modal={false}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="gap-2 shrink-0"
          aria-label="Filter by role and department"
        >
          <Filter className="h-4 w-4" />
          <span>Filter</span>
          {activeCount > 0 && (
            <Badge
              variant="secondary"
              className="ml-0.5 h-5 min-w-5 px-1.5 rounded-full text-xs font-semibold bg-[#0B1437] text-white tabular-nums"
            >
              {activeCount}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align={align} className="w-80 p-4 space-y-4">
        <div className="flex items-center justify-between min-h-7">
          <h4 className="font-semibold text-sm">Filter by</h4>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClear}
            disabled={activeCount === 0}
            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1 disabled:opacity-0 disabled:pointer-events-none"
          >
            <X className="h-3.5 w-3.5" />
            Clear all
          </Button>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="filter-role" className="text-xs font-medium text-muted-foreground">
            Role
          </Label>
          <div className="relative">
            <select
              id="filter-role"
              value={role}
              onChange={(e) => onRoleChange(e.target.value)}
              className="flex h-10 w-full appearance-none rounded-md border border-input bg-background pl-3 pr-9 py-2 text-sm text-foreground ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
            >
              <option value="">All Roles</option>
              {roleOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 opacity-50" />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="filter-department" className="text-xs font-medium text-muted-foreground">
            Department
          </Label>
          <div className="relative">
            <select
              id="filter-department"
              value={departmentId}
              onChange={(e) => onDepartmentChange(e.target.value)}
              className="flex h-10 w-full appearance-none rounded-md border border-input bg-background pl-3 pr-9 py-2 text-sm text-foreground ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
            >
              <option value="">All Departments</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 opacity-50" />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
