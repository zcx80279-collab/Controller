import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import Widget from './Widget.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(window.location.hash === '#widget' ? <Widget /> : <App />);
