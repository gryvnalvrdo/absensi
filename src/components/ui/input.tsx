import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "cn"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-10 w-full min-w-0 rounded-[10px] border border-[#D4D7DC] bg-white px-3 py-1.5 text-base text-[#232425] transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-[#5F6368] hover:border-[#A8AEB8] focus-visible:border-[#2A58EF] focus-visible:ring-3 focus-visible:ring-[#2A58EF]/20 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-zinc-100/80 disabled:opacity-60 aria-invalid:border-[#BF3500] aria-invalid:ring-3 aria-invalid:ring-[#BF3500]/20 lg:h-9 lg:text-sm",
        className
      )}
      {...props}
    />
  )
}

export { Input }
