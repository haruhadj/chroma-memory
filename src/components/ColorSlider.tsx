import { motion } from "motion/react";
import { playSliderChange } from "../utils/soundUtils";

interface ColorSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  gradient: string;
  unit?: string;
}

export default function ColorSlider({
  label,
  value,
  min,
  max,
  onChange,
  gradient,
  unit = ""
}: ColorSliderProps) {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    playSliderChange();
    onChange(Number(e.target.value));
  };

  return (
    <div className="flex flex-col gap-2 w-full" role="group" aria-label={`${label} slider`}>
      <div className="flex justify-between items-center">
        <span id={`${label}-label`} className="text-xs font-mono uppercase tracking-widest text-zinc-500">
          {label}
        </span>
        <span className="text-sm font-mono font-medium text-zinc-200" aria-live="polite" aria-atomic="true">
          {value}{unit}
        </span>
      </div>
      <div className="relative h-6 flex items-center">
        {/* Track Background */}
        <div
          className="absolute inset-0 h-2 my-auto rounded-full border border-zinc-800"
          style={{ background: gradient }}
          aria-hidden="true"
        />
        
        {/* Input Range */}
        <input
          type="range"
          min={min}
          max={max}
          value={value}
          onChange={handleChange}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10 focus:outline-none"
          aria-labelledby={`${label}-label`}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          role="slider"
        />

        {/* Custom Thumb */}
        <motion.div
          className="absolute w-4 h-6 bg-white rounded-sm shadow-lg pointer-events-none border border-zinc-400"
          style={{
            left: `${((value - min) / (max - min)) * 100}%`,
            transform: "translateX(-50%)"
          }}
          animate={{ 
            left: `${((value - min) / (max - min)) * 100}%`,
            scale: [1, 1.1, 1]
          }}
          transition={{ 
            left: { type: "spring", stiffness: 300, damping: 30 },
            scale: { duration: 0.2 }
          }}
        >
          <div className="w-px h-3 bg-zinc-300 mx-auto mt-1.5" />
        </motion.div>
      </div>
    </div>
  );
}
