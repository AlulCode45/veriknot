import { createContext, useContext } from 'react';

export type VariableCategory =
  | 'Arrange'
  | 'Environment'
  | 'Secret'
  | 'Node Extract'
  | 'Node Output';

export interface VariableSuggestion {
  token: string;
  label: string;
  category: VariableCategory;
  preview?: string;
}

export const VariableSuggestionsContext = createContext<VariableSuggestion[]>([]);

export function useVariableSuggestions(): VariableSuggestion[] {
  return useContext(VariableSuggestionsContext);
}
