import type { ManeuverType } from '@navivote/consensus';
import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  LogOut,
  Merge,
  Navigation,
  RefreshCw,
  Undo2,
} from 'lucide-react';

export function ManeuverIcon({
  maneuver,
  size = 28,
}: {
  maneuver: ManeuverType;
  size?: number;
}) {
  switch (maneuver) {
    case 'LEFT':
    case 'SHARP_LEFT':
      return <CornerUpLeft size={size} strokeWidth={2.5} />;
    case 'SLIGHT_LEFT':
      return <ArrowUpLeft size={size} strokeWidth={2.5} />;
    case 'RIGHT':
    case 'SHARP_RIGHT':
      return <CornerUpRight size={size} strokeWidth={2.5} />;
    case 'SLIGHT_RIGHT':
      return <ArrowUpRight size={size} strokeWidth={2.5} />;
    case 'UTURN':
      return <Undo2 size={size} strokeWidth={2.5} />;
    case 'HIGHWAY_ENTER':
      return <Merge size={size} strokeWidth={2.5} />;
    case 'HIGHWAY_EXIT':
      return <LogOut size={size} strokeWidth={2.5} />;
    case 'ROUNDABOUT':
      return <RefreshCw size={size} strokeWidth={2.4} />;
    case 'DESTINATION':
      return <Flag size={size} strokeWidth={2.4} />;
    case 'STRAIGHT':
      return <ArrowUp size={size} strokeWidth={2.5} />;
    case 'OTHER':
    default:
      return <Navigation size={size} strokeWidth={2.4} />;
  }
}
