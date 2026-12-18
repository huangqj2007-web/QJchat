import React from 'react';
import {
  BarChart3,
  BookOpen,
  Briefcase,
  Calculator,
  Code2,
  Globe,
  GraduationCap,
  Palette,
  PenLine,
  Shield,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { ToolIconKey } from '../utils/tools';

export const ToolIcon: React.FC<{ icon: ToolIconKey; className?: string }> = ({
  icon,
  className = 'w-4 h-4',
}) => {
  switch (icon) {
    case 'graduation':
      return <GraduationCap className={className} />;
    case 'sliders':
      return <SlidersHorizontal className={className} />;
    case 'globe':
      return <Globe className={className} />;
    case 'palette':
      return <Palette className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'pen':
      return <PenLine className={className} />;
    case 'chart':
      return <BarChart3 className={className} />;
    case 'book':
      return <BookOpen className={className} />;
    case 'code':
      return <Code2 className={className} />;
    case 'briefcase':
      return <Briefcase className={className} />;
    case 'calculator':
      return <Calculator className={className} />;
    case 'sparkles':
    default:
      return <Sparkles className={className} />;
  }
};
