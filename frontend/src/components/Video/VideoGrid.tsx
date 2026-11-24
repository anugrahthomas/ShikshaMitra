import { cn } from "../../lib/cn.ts";
import VideoCard, { type Tile } from "./VideoCard.tsx";

/** Responsive grid: 1→full, 2→halves, 3-4→2×2, 5-6→3×2, 7-9→3×3, else 4 cols. */
function gridClass(count: number): string {
  if (count <= 1) return "grid-cols-1";
  if (count === 2) return "grid-cols-1 sm:grid-cols-2";
  if (count <= 4) return "grid-cols-2";
  if (count <= 6) return "grid-cols-2 lg:grid-cols-3";
  if (count <= 9) return "grid-cols-3";
  return "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4";
}

export default function VideoGrid({ tiles }: { tiles: Tile[] }) {
  return (
    <div className={cn("grid min-h-0 flex-1 content-center gap-3", gridClass(tiles.length))}>
      {tiles.map((tile) => (
        <VideoCard key={tile.id} tile={tile} />
      ))}
    </div>
  );
}
