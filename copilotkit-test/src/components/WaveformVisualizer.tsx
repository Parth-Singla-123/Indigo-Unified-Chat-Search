"use client";

interface WaveformVisualizerProps {
  audioLevel: number; // 0-1
}

const BAR_COUNT = 20;
const MIN_HEIGHT = 4;
const MAX_HEIGHT = 24;

export function WaveformVisualizer({ audioLevel }: WaveformVisualizerProps) {
  // Generate bar heights with some variation
  const getBarHeight = (index: number): number => {
    const centerIndex = Math.floor(BAR_COUNT / 2);
    const distFromCenter = Math.abs(index - centerIndex);
    const centerBias = 1 - distFromCenter * (0.8 / BAR_COUNT);
    const height =
      MIN_HEIGHT + (MAX_HEIGHT - MIN_HEIGHT) * audioLevel * centerBias;
    // Add slight variation per bar for natural feel
    const variation = Math.sin(Date.now() / 150 + index * 1.5) * 2 * audioLevel;
    return Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, height + variation));
  };

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-evenly",
        width: "100%",
        height: "32px",
        padding: "0 4px",
      }}
    >
      {Array.from({ length: BAR_COUNT }).map((_, i) => (
        <div
          key={i}
          style={{
            width: "3px",
            height: `${getBarHeight(i)}px`,
            backgroundColor: "#0078D4",
            borderRadius: "2px",
            transition: "height 0.1s ease-out",
          }}
        />
      ))}
    </div>
  );
}
