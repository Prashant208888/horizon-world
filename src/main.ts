import './style.css';
import { GameEngine } from './game/GameEngine';
import { UIManager } from './ui/UIManager';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const engine = new GameEngine(canvas);
new UIManager(engine);

// Expose minimal handle for debugging / automated inspection
(window as unknown as { __HORIZON__: GameEngine }).__HORIZON__ = engine;
