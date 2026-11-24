import type { ReactNode } from "react";

import type { ExportPrivacySelection } from "./exportPrivacy";
import type { FamilyFocus } from "./focusedFamily";
import type { RelationshipLanguage } from "../../shared/types";
import type { Translator } from "../../shared/i18n";
import type {
  AppLanguage, FamilyRelationship, GenerationLimits, Person, SceneLifeSummaryOptions, ViewportState
} from "../../shared/types";

export interface TreeCanvasHandle {
  fitAll: () => void;
  focusPerson: (personId: string) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  exportPng: (privacy: ExportPrivacySelection) => Promise<void>;
  exportSvg: (privacy: ExportPrivacySelection) => Promise<void>;
}

export interface TreeCanvasProps {
  familyFocus?: FamilyFocus;
  treeTitle: string;
  people: Person[];
  relationships: FamilyRelationship[];
  selectedPersonId?: string;
  generationLimits: GenerationLimits;
  language: AppLanguage;
  relationshipLanguage?: RelationshipLanguage;
  initialViewport?: ViewportState;
  t: Translator;
  onAddRelative: (personId: string) => void;
  onEditPerson: (personId: string) => void;
  onSelectPerson: (personId: string) => void;
  onDeselectPerson: () => void;
  onCanvasInteract: () => void;
  onViewportChange: (viewport: ViewportState) => void;
  emptyContent?: ReactNode;
  readOnly?: boolean;
  actionsVisible?: boolean;
  lifeSummaryOptions?: SceneLifeSummaryOptions;
}

