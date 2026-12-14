import * as React from 'react'
import { cn } from '../../lib/utils'

interface SliderProps {
  className?: string
  min?: number
  max?: number
  step?: number
  value?: number
  defaultValue?: number
  onValueChange?: (value: number) => void
  disabled?: boolean
}

const Slider = React.forwardRef<HTMLDivElement, SliderProps>(
  ({ className, min = 0, max = 100, step = 1, value, defaultValue, onValueChange, disabled, ...props }, ref) => {
    const [internalValue, setInternalValue] = React.useState(defaultValue ?? min)
    const isControlled = value !== undefined
    const currentValue = isControlled ? value : internalValue

    const percentage = ((currentValue - min) / (max - min)) * 100

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const newValue = Number(e.target.value)
      if (!isControlled) setInternalValue(newValue)
      onValueChange?.(newValue)
    }

    return (
      <div
        ref={ref}
        className={cn(
          'relative flex w-full touch-none select-none items-center py-2',
          disabled && 'pointer-events-none opacity-50',
          className,
        )}
        {...props}
      >
        <div className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-foreground/10">
          <div
            className="absolute h-full rounded-full bg-primary transition-[width] duration-100 ease-out"
            style={{ width: `${percentage}%` }}
          />
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={currentValue}
          onChange={handleChange}
          disabled={disabled}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          style={{ margin: 0 }}
        />
        <div
          className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border border-black/10 bg-white shadow-[0_2px_6px_rgba(10,18,36,0.28)] transition-[border-color] hover:border-primary/60"
          style={{ left: `calc(${percentage}% - ${percentage === 0 ? 0 : percentage === 100 ? 1 : 0.5}rem)` }}
        />
      </div>
    )
  },
)
Slider.displayName = 'Slider'

export { Slider }
