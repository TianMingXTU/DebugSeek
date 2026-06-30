import { Level } from "../types";

export interface GenerateParams {
  language: string;
  domain: string;
  level: Level;
  userRequirement?: string;
}
