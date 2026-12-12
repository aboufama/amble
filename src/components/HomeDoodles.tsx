import { useId } from 'react';
import './homeArt.css';

/** A tiny platform game. Everything sits on a four-pixel grid, including the landing pose. */
function Orchard() {
  return (
    <svg className="orchard" viewBox="0 0 260 288" shapeRendering="crispEdges">
      <g className="pixel-cloud">
        <path fill="#bbd7ef" d="M24 76h8v-8h12V56h24v8h12v8h12v12H24z"/>
        <path fill="#fffdf7" d="M24 72h8v-8h12V52h24v8h12v8h12v8H24z"/>
        <path fill="#d6e8f7" d="M44 68h20v-8h4v12H44zM196 112h8v-8h12v4h12v4h8v8h-40z"/>
      </g>
      <g className="token">
        <path fill="#bc642d" d="M124 28h16v4h4v4h4v24h-4v4h-4v4h-16v-4h-4v-4h-4V36h4v-4h4z"/>
        <path fill="#ffca3a" d="M124 32h12v4h4v20h-4v4h-12v-4h-4V36h4z"/>
        <path fill="#fff4ae" d="M124 32h12v4h-12v8h-4v-8h4zM128 40h4v12h-4z"/>
        <path fill="#ed8b25" d="M132 40h4v16h-8v-4h4z"/>
      </g>
      <path fill="#efad3c" d="M100 52h4v4h4v4h-4v4h-4v-4h-4v-4h4zM164 28h4v4h4v4h-4v4h-4v-4h-4v-4h4z"/>
      <path fill="#815148" d="M48 184h164v32h-12v8h-16v16h-20v-8h-20v16h-12v12h-20v-12h-8v-12H80v-12H60v-16H48z"/>
      <path fill="#b57149" d="M56 196h132v20h-12v12h-12v-8h-20v8h-12v16h-20v-16H88v-12H68v-8H56z"/>
      <path fill="#d99658" d="M76 204h12v8H76zM108 216h8v8h-8zM148 208h16v4h-16zM124 232h8v8h-8z"/>
      <path fill="#318270" d="M44 180h172v16h-8v8h-12v-8h-24v8h-12v-12h-32v16h-12v-8H88v-8H68v8H48v-8h-4z"/>
      <path fill="#75bc55" d="M44 172h172v16h-16v4h-8v-8h-28v12h-4v-8h-36v8h-8v-8H80v-4H60v8H44z"/>
      <path fill="#b5df63" d="M44 172h172v8H44zM60 164h4v8h-4zM52 160h4v8h-4zM192 164h8v8h-8z"/>
      <path fill="#4d9952" d="M80 152h4v20h-4zM72 160h8v4h-8zM184 156h4v16h-4zM188 164h8v4h-8z"/>
      <path fill="#f37977" d="M80 140h4v4h4v8h-4v4h-4v-4h-4v-8h4z"/>
      <path fill="#ffcd5b" d="M184 148h4v4h4v4h-4v4h-4v-4h-4v-4h4z"/>
      <path fill="#509745" d="M100 176h60v4h-60z"/>
      <g className="hopper">
        <path fill="#345142" d="M124 116v-8h-8v-4h-4v-4h-4V88h12v4h8v8h4v-4h8v-4h12v12h-4v4h-8v4h-8v4z"/>
        <path fill="#85c244" d="M112 92h8v4h4v8h-4v-4h-8zM136 100h8v-4h4v8h-12z"/>
        <path fill="#613837" d="M116 112h28v4h8v8h4v8h4v24h-4v8h-8v8h-16v-4h-8v4h-16v-8h-4v-8h-4v-24h4v-8h4v-8h8z"/>
        <path fill="#ee772d" d="M116 116h28v4h4v8h4v4h4v24h-4v4h-8v4h-28v-4h-8v-4h-4v-24h4v-8h4v-4h4z"/>
        <path fill="#ffb438" d="M116 116h24v4h8v8h4v24h-8v4h-32v-4h-8v-20h4v-8h4v-4h4z"/>
        <path fill="#ffe89a" d="M112 124h4v-4h8v4h-8v4h-4z"/>
        <path fill="#492c35" d="M120 132h4v8h-4zM144 132h4v8h-4zM128 140h4v4h4v-4h4v4h-4v4h-4v-4h-4z"/>
        <path fill="#ff7960" d="M112 140h8v4h-8zM148 140h4v4h-4z"/>
      </g>
    </svg>
  );
}

/** Two halves of a ring wrap around the planet. Each instance owns its paint servers. */
function Orbit() {
  const id = useId();
  return (
    <svg className="orbit" viewBox="0 0 260 288">
      <defs>
        <radialGradient id={id+'ball'} cx=".33" cy=".22" r=".79">
          <stop stopColor="#f6efff"/><stop offset=".28" stopColor="#cdbaff"/><stop offset=".62" stopColor="#9781f2"/>
          <stop offset=".89" stopColor="#6147bf"/><stop offset="1" stopColor="#9276df"/>
        </radialGradient>
        <linearGradient id={id+'ring'} x2="0.75" y2="1">
          <stop stopColor="#e36a62"/><stop offset=".5" stopColor="#ffb87a"/><stop offset=".72" stopColor="#ffe9aa"/><stop offset="1" stopColor="#ff9557"/>
        </linearGradient>
        <radialGradient id={id+'moon'} cx=".3" cy=".25" r=".8">
          <stop stopColor="#fff"/><stop offset=".5" stopColor="#8fe4eb"/><stop offset="1" stopColor="#4398be"/>
        </radialGradient>
      </defs>
      <g className="drifter">
        <g transform="rotate(-19 130 144)">
          <ellipse cx="130" cy="151" rx="100" ry="21" stroke="#e98459" strokeWidth="10" fill="none"/>
          <circle cx="130" cy="144" r="65" fill={'url(#'+id+'ball)'}/>
          <path d="M98 104Q111 92 132 92" fill="none" stroke="white" strokeOpacity=".72" strokeWidth="7" strokeLinecap="round"/>
          <ellipse cx="89" cy="115" rx="3" ry="4" fill="white" opacity=".75"/>
          <g fill="#422b72" className="planet-eyes">
            <ellipse cx="101" cy="135" rx="5" ry="8"/><ellipse cx="145" cy="135" rx="5" ry="8"/>
          </g>
          <path d="M116 143q7 9 14 0" fill="none" stroke="#422b72" strokeWidth="3.5" strokeLinecap="round"/>
          <g fill="#ff9da8" opacity=".78">
            <ellipse cx="89" cy="145" rx="8" ry="5"/><ellipse cx="157" cy="145" rx="8" ry="5"/>
          </g>
          <path d="M76 173Q130 187 184 173" fill="none" stroke="#39238c" strokeOpacity=".25" strokeWidth="10"/>
          <path d="M30 151a100 21 0 0 0 200 0" stroke={'url(#'+id+'ring)'} strokeWidth="13" strokeLinecap="round" fill="none"/>
          <path d="M32 149c6 18 117 24 173 10" fill="none" stroke="#fff3ce" strokeWidth="2.5" strokeLinecap="round"/>
        </g>
      </g>
      <circle className="moon" cx="187" cy="232" r="16" fill={'url(#'+id+'moon)'}/>
      <path className="gleam" fill="#e9ad41" d="M64 45Q65 61 78 62Q65 64 64 79Q62 64 49 62Q62 60 64 45M216 62q1 9 9 10q-8 1-9 11q-1-10-9-11q8-1 9-10"/>
      <path fill="#ad8bed" d="M86 224q2 12 12 13q-10 2-12 14q-2-12-12-14q10-1 12-13"/>
      <circle cx="92" cy="42" r="4" fill="#f2af78"/><circle cx="215" cy="202" r="4" fill="#9d8aed"/>
    </svg>
  );
}

export function HomeDoodles() {
  return (
    <div className="home-art" aria-hidden="true">
      <Orchard />
      <svg className="ink" viewBox="0 0 180 100" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 50l33-4M32 62l13-2M43 31l17 1"/>
        <g className="ink-ghost">
          <path fill="#90d7c5" stroke="none" d="M56 76Q63 14 95 26T110 83L98 71L85 79L76 69L67 76Z"/>
          <path d="M52 74C61 39 63 18 91 21Q121 25 106 80L94 69L83 76L73 65L62 73L60 64Z"/>
          <path strokeWidth="4" d="M86 41l-1 5m14-4-1 5"/>
          <path d="M88 51q4 5 7 0M69 50q7 3 9-2"/>
        </g>
        <path fill="#f4bd54" d="M146 26l-3 10-10 3 10 2 4 10 2-10 10-3-10-2Z"/>
      </svg>
      <svg className="paper" viewBox="0 0 180 100">
        <path d="M10 76C76 88 75 33 50 50S82 89 109 59" stroke="currentColor" strokeDasharray="2 6" strokeLinecap="round" strokeWidth="2" fill="none"/>
        <g className="fold">
          <path fill="#ba445f" d="M102 55L162 20 121 66 98 79Z"/>
          <path fill="#f09193" d="M68 35L162 20 103 56Z"/>
          <path fill="#ee6778" d="M108 61L162 20 135 85Z"/>
          <path fill="#ffbbb1" d="M108 61L162 20 98 79Z"/>
          <path fill="#ffcdc2" d="M68 35L162 20 90 41Z"/>
        </g>
      </svg>
      <Orbit />
    </div>
  );
}
