export type JobState =
  | "queued"
  | "planning"
  | "processing"
  | "completed"
  | "partially_completed"
  | "failed"
  | "clarification_required";

export type StickerPreview = {
  number: number;
  scene: string;
  image_url: string;
  download_url: string;
};

export type FailedSticker = {
  number: number;
  scene: string;
  message: string;
};

export type JobStatus = {
  job_id: string;
  status: JobState;
  total: number;
  completed: number;
  failed: number;
  progress: number;
  current_step: string;
  message: string;
  plan_ready: boolean;
  previews: StickerPreview[];
  failed_stickers: FailedSticker[];
  provider_used: string;
  provider_notice: string;
};

export type PlannedSticker = {
  number: number;
  scene: string;
  expression: string;
  action: string;
  background: string;
  generation_prompt: string;
  preserved_user_requirement: string;
};

export type StickerPlan = {
  clarification_required: boolean;
  clarification_message: string;
  character_description: string;
  overall_style: string;
  overall_theme: string;
  color_palette: string[];
  consistency_rules: string[];
  requested_assignments: string[];
  stickers: PlannedSticker[];
};

export type ReferenceMode = "same_character" | "style_reference";
