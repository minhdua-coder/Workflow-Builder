/* ===================== State ===================== */
let state = { nodes:[], edges:[], view:{x:0,y:0,k:1}, seq:1, counters:{} };
let selected = null;                // {kind:'node'|'edge', id}
const els = new Map();              // nodeId -> element

const $ = s => document.querySelector(s);
const canvas=$('#canvas'), world=$('#world'), layer=$('#nodes'), gEdges=$('#gEdges'), edgeUi=$('#edgeUi'), segHi=$('#segHi'), edgeBar=$('#edgeBar'), preview=$('#preview');
const SVGNS='http://www.w3.org/2000/svg';
const svgEl=(t,a={})=>{const e=document.createElementNS(SVGNS,t);for(const k in a)e.setAttribute(k,a[k]);return e};
