/**
 * Hook for managing animation-specific parameters
 * Each animation can have its own configurable parameters
 * State is shared via AnimationParametersContext so that sliders (ThemeSection)
 * and AnimatedBackground (App) use the same values.
 * Ported from MynetworK with logviewr_* localStorage keys.
 */

import { useState, useEffect, useCallback, createContext, useContext } from 'react';
import type { FullAnimationId } from './useBackgroundAnimation';
import { CYCLEABLE_ANIMATION_IDS } from './useBackgroundAnimation';

export type AnimationParameterValue = string | number | boolean | any[];

export interface AnimationParameter {
  name: string;
  type: 'color' | 'number' | 'range' | 'boolean' | 'string' | 'array';
  default: AnimationParameterValue;
  min?: number;
  max?: number;
  step?: number;
  descriptionKey?: string;
  enum?: string[];
}

export type AnimationParameters = Record<string, AnimationParameterValue>;

export const ANIMATION_PARAMETERS: Record<FullAnimationId, AnimationParameter[]> = {
  'animation.all': [
    { name: 'cycleAnimations', type: 'array', default: [...CYCLEABLE_ANIMATION_IDS], descriptionKey: 'theme.animationSettings.animationsInTheCycleTickTheOnesToShow' },
    { name: 'cycleDuration', type: 'range', default: 60, min: 5, max: 43200, step: 5, descriptionKey: 'theme.animationSettings.timeEachAnimationIsShown5STo12H' },
    { name: 'cycleRandom', type: 'boolean', default: false, descriptionKey: 'theme.animationSettings.randomOrderOfTheAnimations' },
    { name: 'cycleLoop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatTheCycleOffOnce' },
  ],
  'animation.72.playstation-3-bg-style': [
    { name: 'speed', type: 'range', default: 0.5, min: 0.1, max: 2.0, step: 0.1, descriptionKey: 'theme.animationSettings.ribbonSpeed0120' },
    { name: 'waveColor', type: 'color', default: 'rgb(31, 29, 139)', descriptionKey: 'theme.animationSettings.ribbonColourRgb' },
    { name: 'targetFPS', type: 'range', default: 60, min: 10, max: 100, step: 5, descriptionKey: 'theme.animationSettings.targetFramesPerSecond10100' },
    { name: 'animationTimeout', type: 'range', default: 5000, min: 0, max: 60000, step: 1000, descriptionKey: 'theme.animationSettings.stopAfterMs0Never' },
    { name: 'enableAnimationTimeout', type: 'boolean', default: false, descriptionKey: 'theme.animationSettings.stopTheAnimationAfterTheDelay' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
  'animation.1.home-assistant-particles': [
    { name: 'particleCount', type: 'range', default: 50, min: 20, max: 100, step: 5, descriptionKey: 'theme.animationSettings.numberOfParticles' },
    { name: 'connectionDistance', type: 'range', default: 150, min: 100, max: 250, step: 10, descriptionKey: 'theme.animationSettings.linkDistance' },
    { name: 'particleColor', type: 'color', default: '#6366f1', descriptionKey: 'theme.animationSettings.particleColour' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
  'animation.80.particle-waves': [
    { name: 'speed', type: 'range', default: 0.8, min: 0.1, max: 15.0, step: 0.1, descriptionKey: 'theme.animationSettings.waveSpeed01Slow15VeryFast' },
    { name: 'particleSize', type: 'range', default: 1.2, min: 0.5, max: 3.0, step: 0.1, descriptionKey: 'theme.animationSettings.particleSize' },
    { name: 'waveHeight', type: 'range', default: 3, min: 1, max: 8, step: 0.5, descriptionKey: 'theme.animationSettings.waveHeight' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
  'animation.93.particules-line': [
    { name: 'speed', type: 'range', default: 0.2, min: 0.1, max: 2.0, step: 0.1, descriptionKey: 'theme.animationSettings.animationSpeed0120' },
    { name: 'particleSize', type: 'range', default: 1.2, min: 0.5, max: 3.0, step: 0.1, descriptionKey: 'theme.animationSettings.particleSize' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
  'animation.10.css-dark-particles': [
    { name: 'speed', type: 'range', default: 0.1, min: 0.05, max: 2.0, step: 0.05, descriptionKey: 'theme.animationSettings.animationSpeed005Slow20Fast' },
    { name: 'particleCount', type: 'range', default: 200, min: 50, max: 400, step: 10, descriptionKey: 'theme.animationSettings.numberOfParticles50400' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
  'animation.79.canvas-ribbons': [
    { name: 'speed', type: 'range', default: 0.1, min: 0.1, max: 2.0, step: 0.1, descriptionKey: 'theme.animationSettings.animationSpeed0120' },
    { name: 'wavesCount', type: 'range', default: 3, min: 1, max: 8, step: 1, descriptionKey: 'theme.animationSettings.numberOfWaves18' },
    { name: 'ribbonWidth', type: 'range', default: 120, min: 50, max: 200, step: 10, descriptionKey: 'theme.animationSettings.ribbonWidth50200' },
    { name: 'amplitude', type: 'range', default: 0.5, min: 0.1, max: 1.5, step: 0.1, descriptionKey: 'theme.animationSettings.curveHeight0115' },
    { name: 'rotation', type: 'range', default: 45, min: 0, max: 360, step: 5, descriptionKey: 'theme.animationSettings.rotationInDegrees0360' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
  'animation.90.aurora': [
    { name: 'speed', type: 'range', default: 0.5, min: 0.1, max: 2.0, step: 0.1, descriptionKey: 'theme.animationSettings.movementSpeed0120' },
    { name: 'blurIntensity', type: 'range', default: 60, min: 10, max: 100, step: 5, descriptionKey: 'theme.animationSettings.blur10100' },
    { name: 'colorIntensity', type: 'range', default: 0.7, min: 0.3, max: 1.0, step: 0.1, descriptionKey: 'theme.animationSettings.colourIntensity0310' },
    { name: 'streakCount', type: 'range', default: 7, min: 3, max: 12, step: 1, descriptionKey: 'theme.animationSettings.numberOfAuroraStreaks312' },
    { name: 'targetFPS', type: 'range', default: 60, min: 10, max: 100, step: 5, descriptionKey: 'theme.animationSettings.targetFramesPerSecond10100' },
    { name: 'animationTimeout', type: 'range', default: 5000, min: 0, max: 60000, step: 1000, descriptionKey: 'theme.animationSettings.stopAfterMs0Never' },
    { name: 'enableAnimationTimeout', type: 'boolean', default: false, descriptionKey: 'theme.animationSettings.stopTheAnimationAfterTheDelay' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
  'animation.92.aurora-v2': [
    { name: 'speed', type: 'range', default: 0.5, min: 0.1, max: 2.0, step: 0.1, descriptionKey: 'theme.animationSettings.movementSpeed0120' },
    { name: 'blurIntensity', type: 'range', default: 60, min: 10, max: 100, step: 5, descriptionKey: 'theme.animationSettings.blur10100' },
    { name: 'colorIntensity', type: 'range', default: 0.7, min: 0.3, max: 1.0, step: 0.1, descriptionKey: 'theme.animationSettings.colourIntensity0310' },
    { name: 'streakCount', type: 'range', default: 7, min: 3, max: 12, step: 1, descriptionKey: 'theme.animationSettings.numberOfAuroraStreaks312' },
    { name: 'targetFPS', type: 'range', default: 60, min: 10, max: 100, step: 5, descriptionKey: 'theme.animationSettings.targetFramesPerSecond10100' },
    { name: 'animationTimeout', type: 'range', default: 5000, min: 0, max: 60000, step: 1000, descriptionKey: 'theme.animationSettings.stopAfterMs0Never' },
    { name: 'enableAnimationTimeout', type: 'boolean', default: false, descriptionKey: 'theme.animationSettings.stopTheAnimationAfterTheDelay' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
  'animation.94.alien-blackout': [
    { name: 'speed', type: 'range', default: 0.5, min: 0.1, max: 2.0, step: 0.1, descriptionKey: 'theme.animationSettings.starScrollingSpeed0120' },
    { name: 'starCount', type: 'range', default: 2000, min: 500, max: 5000, step: 100, descriptionKey: 'theme.animationSettings.numberOfStars5005000' },
    { name: 'starSize', type: 'range', default: 2.5, min: 1.0, max: 5.0, step: 0.1, descriptionKey: 'theme.animationSettings.starSize1050' },
    { name: 'targetFPS', type: 'range', default: 60, min: 10, max: 100, step: 5, descriptionKey: 'theme.animationSettings.targetFramesPerSecond10100' },
    { name: 'animationTimeout', type: 'range', default: 5000, min: 0, max: 60000, step: 1000, descriptionKey: 'theme.animationSettings.stopAfterMs0Never' },
    { name: 'enableAnimationTimeout', type: 'boolean', default: false, descriptionKey: 'theme.animationSettings.stopTheAnimationAfterTheDelay' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
  'animation.95.bit-ocean': [
    { name: 'speed', type: 'range', default: 1.0, min: 0.2, max: 2.0, step: 0.1, descriptionKey: 'theme.animationSettings.oceanSpeed0220' },
    { name: 'pointSize', type: 'range', default: 2, min: 1, max: 5, step: 0.5, descriptionKey: 'theme.animationSettings.dotSize15' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
  'animation.96.stars': [
    { name: 'speed', type: 'range', default: 0.1, min: 0.1, max: 2.0, step: 0.1, descriptionKey: 'theme.animationSettings.animationSpeed0120' },
    { name: 'starCount', type: 'range', default: 1200, min: 300, max: 3000, step: 100, descriptionKey: 'theme.animationSettings.numberOfStars3003000' },
    { name: 'starColor', type: 'color', default: '#6eb5ff', descriptionKey: 'theme.animationSettings.starColourPalette' },
    { name: 'hue', type: 'range', default: 217, min: 0, max: 360, step: 1, descriptionKey: 'theme.animationSettings.starHue0360UsedWhenNoColourIsChosen' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
  'animation.97.space': [
    { name: 'speed', type: 'range', default: 0.5, min: 0.1, max: 2.0, step: 0.1, descriptionKey: 'theme.animationSettings.animationSpeed0120' },
    { name: 'particleCount', type: 'range', default: 500, min: 100, max: 1000, step: 50, descriptionKey: 'theme.animationSettings.numberOfParticles1001000' },
    { name: 'particleSize', type: 'range', default: 0.5, min: 0.1, max: 2.0, step: 0.1, descriptionKey: 'theme.animationSettings.baseParticleSize0120' },
    { name: 'defaultSpeed', type: 'range', default: 0.4, min: 0.1, max: 1.0, step: 0.1, descriptionKey: 'theme.animationSettings.normalSpeed0110' },
    { name: 'boostSpeed', type: 'range', default: 300, min: 100, max: 500, step: 10, descriptionKey: 'theme.animationSettings.boostedSpeed100500' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
  'animation.98.sidelined': [
    { name: 'speed', type: 'range', default: 0.5, min: 0.1, max: 2.0, step: 0.1, descriptionKey: 'theme.animationSettings.animationSpeed0120' },
    { name: 'lineCount', type: 'range', default: 3, min: 2, max: 10, step: 1, descriptionKey: 'theme.animationSettings.numberOfLines210' },
    { name: 'lineColor', type: 'color', default: '#a78bfa', descriptionKey: 'theme.animationSettings.lineColourPalette' },
    { name: 'hue', type: 'range', default: 260, min: 0, max: 360, step: 1, descriptionKey: 'theme.animationSettings.lineHue0360UsedWhenNoColourIsChosen' },
    { name: 'loop', type: 'boolean', default: true, descriptionKey: 'theme.animationSettings.repeatOffOnceThenPause' },
  ],
};

const ANIMATION_PARAMS_KEY_PREFIX = 'logviewr_animation_params_';

function getStorageKey(animationId: FullAnimationId): string {
  return `${ANIMATION_PARAMS_KEY_PREFIX}${animationId}`;
}

export function getStoredAnimationParameters(animationId: FullAnimationId): AnimationParameters {
  try {
    const key = getStorageKey(animationId);
    const stored = localStorage.getItem(key);
    if (stored) {
      const parsed = JSON.parse(stored);
      const defaults = getDefaultParameters(animationId);
      return { ...defaults, ...parsed };
    }
  } catch {
    // ignore
  }
  return getDefaultParameters(animationId);
}

export function setStoredAnimationParameters(
  animationId: FullAnimationId,
  params: AnimationParameters
): void {
  try {
    const key = getStorageKey(animationId);
    localStorage.setItem(key, JSON.stringify(params));
  } catch {
    // ignore
  }
}

export function getDefaultParameters(animationId: FullAnimationId): AnimationParameters {
  const params: AnimationParameters = {};
  const definitions = ANIMATION_PARAMETERS[animationId] || [];
  definitions.forEach((param) => {
    params[param.name] = param.default;
  });
  return params;
}

export type AnimationParametersContextValue = {
  parameters: AnimationParameters;
  setParameter: (name: string, value: AnimationParameterValue) => void;
  resetParameters: () => void;
  parameterDefinitions: AnimationParameter[];
};

export const AnimationParametersContext = createContext<AnimationParametersContextValue | null>(null);

export function useAnimationParametersContext(): AnimationParametersContextValue {
  const ctx = useContext(AnimationParametersContext);
  if (!ctx) {
    throw new Error('useAnimationParametersContext must be used within a provider that supplies AnimationParametersContext');
  }
  return ctx;
}

export function useAnimationParameters(animationId: FullAnimationId) {
  const [parameters, setParametersState] = useState<AnimationParameters>(() =>
    getStoredAnimationParameters(animationId)
  );

  const setParameter = useCallback(
    (name: string, value: AnimationParameterValue) => {
      const newParams = { ...parameters, [name]: value };
      setParametersState(newParams);
      setStoredAnimationParameters(animationId, newParams);
    },
    [animationId, parameters]
  );

  const resetParameters = useCallback(() => {
    const defaults = getDefaultParameters(animationId);
    setParametersState(defaults);
    setStoredAnimationParameters(animationId, defaults);
  }, [animationId]);

  useEffect(() => {
    setParametersState(getStoredAnimationParameters(animationId));
  }, [animationId]);

  return {
    parameters,
    setParameter,
    resetParameters,
    parameterDefinitions: ANIMATION_PARAMETERS[animationId] || [],
  };
}
