import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  Zap, 
  FileCode, 
  Database, 
  Network, 
  AlertTriangle, 
  HelpCircle,
  Code,
  Layers,
  ArrowRight,
  Info,
  Activity,
  Sparkles,
  Maximize,
  Minimize,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Copy,
  Scan
} from 'lucide-react';
import CommandPalette from './CommandPalette';

export default function DependencyTree({ data, selectedTable }) {
  const [selectedNode, setSelectedNode] = useState(null);
  const [hoveredNode, setHoveredNode] = useState(null);
  const [showTriggers, setShowTriggers] = useState(true);
  const [showScripts, setShowScripts] = useState(true);
  const [showDatabase, setShowDatabase] = useState(true);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [expandedClusters, setExpandedClusters] = useState(new Set());
  
  // Draggable Node State
  const [nodeOffsets, setNodeOffsets] = useState({});
  const nodeDragStart = useRef(null);
  const isNodeDragging = useRef(false);

  // Local Command Palette State for Fullscreen
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);

  // Zoom & Pan State
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });

  const applyZoom = (factor) => {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    setTransform(prev => {
      let newScale = prev.scale * factor;
      newScale = Math.max(0.1, Math.min(newScale, 5));
      const actualFactor = newScale / prev.scale;
      return {
        x: cx - (cx - prev.x) * actualFactor,
        y: cy - (cy - prev.y) * actualFactor,
        scale: newScale
      };
    });
  };

  // Keyboard Shortcuts for Full Screen Canvas
  useEffect(() => {
    if (!isFullScreen) return;

    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        e.stopPropagation();
        setIsPaletteOpen(prev => !prev);
        return;
      }

      const PAN_STEP = 50;
      const ZOOM_STEP = 1.2;

      if (e.key === '=' || e.key === '+') {
        applyZoom(ZOOM_STEP);
      } else if (e.key === '-' || e.key === '_') {
        applyZoom(1 / ZOOM_STEP);
      } else if (e.key === 'ArrowUp') {
        setTransform(prev => ({ ...prev, y: prev.y + PAN_STEP }));
      } else if (e.key === 'ArrowDown') {
        setTransform(prev => ({ ...prev, y: prev.y - PAN_STEP }));
      } else if (e.key === 'ArrowLeft') {
        setTransform(prev => ({ ...prev, x: prev.x + PAN_STEP }));
      } else if (e.key === 'ArrowRight') {
        setTransform(prev => ({ ...prev, x: prev.x - PAN_STEP }));
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isFullScreen]);
  
  const containerRef = useRef(null);
  const InspectorIcon = selectedNode?.icon || HelpCircle;

  // Sync state if user exits native fullscreen via Esc key
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFull = !!document.fullscreenElement;
      setIsFullScreen(isFull);
      if (!isFull) {
        setTransform({ x: 0, y: 0, scale: 1 });
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Parse scripts or fallback to demo data
  const parsedGraph = useMemo(() => {
    const table = selectedTable || 'incident';
    
    // Attempt to gather scripts for the table from scan data
    const brs = (data?.brByTable?.[table] || []);
    const css = (data?.csByTable?.[table] || []);
    const ups = (data?.upByTable?.[table] || []);

    const hasRealData = brs.length > 0 || css.length > 0 || ups.length > 0;

    if (!hasRealData) {
      // Fallback demo graph for standard ServiceNow tables
      return {
        table: 'incident',
        nodes: [
          // Triggers (Left Column)
          { id: 't-load', type: 'trigger', name: 'incident onLoad', detail: 'Fires when incident form is initialized in the browser.', icon: Zap, color: 'text-warning' },
          { id: 't-change', type: 'trigger', name: 'incident onChange (caller_id)', detail: 'Fires when Caller field changes value.', icon: Zap, color: 'text-warning' },
          { id: 't-before', type: 'trigger', name: 'incident before insert/update', detail: 'Fires on server before database commit.', icon: Zap, color: 'text-[#a78bfa]' },
          { id: 't-after', type: 'trigger', name: 'incident after update', detail: 'Fires on server after incident is updated.', icon: Zap, color: 'text-[#ec4899]' },

          // Scripts (Center Column)
          { id: 's-validate', type: 'script', name: 'Validate VIP Caller', detail: 'Client Script: Highlights and flashes alert if VIP.', icon: FileCode, scriptBody: `function onChange(control, oldValue, newValue, isLoading, isTemplate) {\n   if (isLoading || newValue === '') {\n      return;\n   }\n   // Check VIP caller asynchronously\n   var caller = g_form.getReference('caller_id', checkVIP);\n}\nfunction checkVIP(caller) {\n   if (caller.vip == 'true') {\n      g_form.showFieldMsg('caller_id', 'VIP Client Selected', 'info');\n   }\n}`, color: 'text-primary' },
          { id: 's-auto', type: 'script', name: 'Auto-Route Escalation', detail: 'Business Rule: Automatically assigns groups based on category.', icon: FileCode, scriptBody: `(function executeRule(current, previous /*null when async*/) {\n   // Auto-route critical incidents to tier-2 support\n   if (current.priority == 1) {\n      current.assignment_group.setError('Critical Priority: Routing to Escalation Team');\n      var groupGr = new GlideRecord('sys_user_group');\n      if (groupGr.get('name', 'Tier 2 Escalations')) {\n         current.assignment_group = groupGr.sys_id;\n      }\n   }\n})(current, previous);`, color: 'text-primary' },
          { id: 's-notify', type: 'script', name: 'Notify Problem Management', detail: 'Business Rule: Link to Problem record and queue notification event.', icon: FileCode, scriptBody: `(function executeRule(current, previous /*null when async*/) {\n   if (current.problem_id) {\n      gs.eventQueue('incident.escalated_to_problem', current, current.problem_id, current.assigned_to);\n      \n      var prob = new GlideRecord('problem');\n      if (prob.get(current.problem_id)) {\n         prob.work_notes = 'Incident ' + current.number + ' linked and escalated.';\n         prob.update();\n      }\n   }\n})(current, previous);`, color: 'text-primary' },

          // Dependencies (Right Column)
          { id: 'd-user', type: 'dependency', name: "GlideRecord('sys_user')", detail: 'Queries active user data in ServiceNow database.', icon: Database, color: 'text-success' },
          { id: 'd-group', type: 'dependency', name: "GlideRecord('sys_user_group')", detail: 'Fetches or updates support groups.', icon: Database, color: 'text-success' },
          { id: 'd-prob', type: 'dependency', name: "GlideRecord('problem')", detail: 'Performs updates on linked Problem records.', icon: Database, color: 'text-success' },
          { id: 'd-event', type: 'dependency', name: "gs.eventQueue('incident.escalated_...')", detail: 'Queues events for email alerts and flow engine.', icon: Network, color: 'text-[#38bdf8]' }
        ],
        links: [
          { source: 't-load', target: 's-validate' },
          { source: 't-change', target: 's-validate' },
          { source: 't-before', target: 's-auto' },
          { source: 't-after', target: 's-notify' },
          
          { source: 's-validate', target: 'd-user' },
          { source: 's-auto', target: 'd-group' },
          { source: 's-notify', target: 'd-prob' },
          { source: 's-notify', target: 'd-event' }
        ]
      };
    }

    // Build graph from real scanned data!
    const nodes = [];
    const links = [];

    // Helper to add nodes unique by ID
    const addNode = (n) => {
      if (!nodes.some(existing => existing.id === n.id)) {
        nodes.push(n);
      }
    };

    // Process Client Scripts
    css.forEach((cs, idx) => {
      const scriptId = `s-cs-${cs.sys_id || idx}`;
      const triggerId = `t-cs-${cs.type || 'onchange'}`;
      
      // Trigger node
      addNode({
        id: triggerId,
        type: 'trigger',
        name: `Client Action: ${cs.type || 'onLoad'}`,
        detail: `Client-side event trigger on ${table}`,
        icon: Zap,
        color: 'text-warning'
      });

      // Script node
      addNode({
        id: scriptId,
        type: 'script',
        name: cs.name || 'Unnamed Client Script',
        detail: `Client Script (Table: ${cs.table})`,
        icon: FileCode,
        scriptBody: cs.script || '',
        color: 'text-primary',
        rawData: cs
      });

      links.push({ source: triggerId, target: scriptId });

      // Search dependencies
      const scriptText = cs.script || '';
      // Find GlideRecord queries
      const grRegex = /new\s+GlideRecord\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
      let grMatch;
      while ((grMatch = grRegex.exec(scriptText)) !== null) {
        const depTable = grMatch[1];
        const depId = `d-gr-${depTable}`;
        addNode({
          id: depId,
          type: 'dependency',
          name: `GlideRecord('${depTable}')`,
          detail: `Synchronous database lookup on '${depTable}' table`,
          icon: Database,
          color: 'text-success'
        });
        links.push({ source: scriptId, target: depId });
      }

      // Find GlideAjax calls
      const gaRegex = /new\s+GlideAjax\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
      let gaMatch;
      while ((gaMatch = gaRegex.exec(scriptText)) !== null) {
        const siName = gaMatch[1];
        const depId = `d-ga-${siName}`;
        addNode({
          id: depId,
          type: 'dependency',
          name: `GlideAjax('${siName}')`,
          detail: `Asynchronous bridge to '${siName}' Script Include`,
          icon: Network,
          color: 'text-[#38bdf8]'
        });
        links.push({ source: scriptId, target: depId });
      }
    });

    // Process Business Rules
    brs.forEach((br, idx) => {
      const scriptId = `s-br-${br.sys_id || idx}`;
      const whenText = br.when || 'before';
      const triggerId = `t-br-${whenText}`;

      // Trigger node
      addNode({
        id: triggerId,
        type: 'trigger',
        name: `Server Action: ${whenText}`,
        detail: `Database trigger during transaction pipeline`,
        icon: Zap,
        color: 'text-[#a78bfa]'
      });

      // Script node
      addNode({
        id: scriptId,
        type: 'script',
        name: br.name || 'Unnamed Business Rule',
        detail: `Business Rule (Table: ${br.collection || br.table})`,
        icon: FileCode,
        scriptBody: br.script || br.script_true || '',
        color: 'text-primary',
        rawData: br
      });

      links.push({ source: triggerId, target: scriptId });

      // Search dependencies
      const scriptText = br.script || br.script_true || '';
      
      // GlideRecord queries
      const grRegex = /new\s+GlideRecord\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
      let grMatch;
      while ((grMatch = grRegex.exec(scriptText)) !== null) {
        const depTable = grMatch[1];
        const depId = `d-gr-${depTable}`;
        addNode({
          id: depId,
          type: 'dependency',
          name: `GlideRecord('${depTable}')`,
          detail: `Server-side database queries for table '${depTable}'`,
          icon: Database,
          color: 'text-success'
        });
        links.push({ source: scriptId, target: depId });
      }

      // Event queue trigger
      const eqRegex = /gs\.eventQueue\s*\(\s*['"]([^'"]+)['"]/g;
      let eqMatch;
      while ((eqMatch = eqRegex.exec(scriptText)) !== null) {
        const eventName = eqMatch[1];
        const depId = `d-eq-${eventName}`;
        addNode({
          id: depId,
          type: 'dependency',
          name: `gs.eventQueue('${eventName}')`,
          detail: `Fires workflow/notification event '${eventName}'`,
          icon: Network,
          color: 'text-[#ec4899]'
        });
        links.push({ source: scriptId, target: depId });
      }
    });

    // Process UI Policies
    ups.forEach((up, idx) => {
      const scriptId = `s-up-${up.sys_id || idx}`;
      const triggerId = 't-up-cond';

      // Trigger node
      addNode({
        id: triggerId,
        type: 'trigger',
        name: `UI Condition Matches`,
        detail: `Form field condition matches rule settings`,
        icon: Zap,
        color: 'text-warning'
      });

      // Script node
      addNode({
        id: scriptId,
        type: 'script',
        name: up.name || 'Unnamed UI Policy',
        detail: `UI Policy (Table: ${up.table})`,
        icon: FileCode,
        scriptBody: `// Scripts executed when condition matches:\n${up.script_true || ''}\n\n// Scripts executed when conditions fail:\n${up.script_false || ''}`,
        color: 'text-primary',
        rawData: up
      });

      links.push({ source: triggerId, target: scriptId });
    });

    // POST-PROCESSING: Smart Node Collapsing
    const finalNodes = [];
    const finalLinks = [];
    
    const scriptToDeps = {};
    const depToScripts = {};
    links.forEach(l => {
      if (!scriptToDeps[l.source]) scriptToDeps[l.source] = [];
      if (!depToScripts[l.target]) depToScripts[l.target] = [];
      scriptToDeps[l.source].push(l.target);
      depToScripts[l.target].push(l.source);
    });

    const collapsedDepIds = new Set();
    const clusterNodes = [];
    const clusterLinks = [];

    Object.entries(scriptToDeps).forEach(([scriptId, depIds]) => {
      const exclusiveDeps = depIds.filter(depId => depToScripts[depId].length === 1 && nodes.find(n => n.id === depId)?.type === 'dependency');
      const clusterId = `cluster-${scriptId}`;
      
      if (exclusiveDeps.length > 3 && !expandedClusters.has(clusterId)) {
        exclusiveDeps.forEach(depId => collapsedDepIds.add(depId));
        clusterNodes.push({
          id: clusterId,
          type: 'dependency',
          name: `${exclusiveDeps.length} Dependencies`,
          detail: 'Click to expand this cluster.',
          icon: Layers,
          color: 'text-text-3',
          isCluster: true
        });
        clusterLinks.push({ source: scriptId, target: clusterId });
      }
    });

    nodes.forEach(n => {
      if (!collapsedDepIds.has(n.id)) finalNodes.push(n);
    });
    finalNodes.push(...clusterNodes);

    links.forEach(l => {
      if (!collapsedDepIds.has(l.target)) finalLinks.push(l);
    });
    finalLinks.push(...clusterLinks);

    return { table, nodes: finalNodes, links: finalLinks };
  }, [data, selectedTable, expandedClusters]);

  // Coordinates calculation for SVG Layout
  const layout = useMemo(() => {
    const { nodes, links } = parsedGraph;

    // Filter nodes by column type and toggles
    const triggers = showTriggers ? nodes.filter(n => n.type === 'trigger') : [];
    const scripts = showScripts ? nodes.filter(n => n.type === 'script') : [];
    const dependencies = showDatabase ? nodes.filter(n => n.type === 'dependency') : [];

    // Layout configuration
    const width = 880;
    const nodeSpacing = 95;
    
    const xCols = {
      trigger: 140,
      script: 440,
      dependency: 740
    };

    const nodeCoords = {};

    // 1. Place Scripts sequentially from the top
    scripts.forEach((node, idx) => {
      nodeCoords[node.id] = { x: xCols.script, y: (idx + 1) * nodeSpacing };
    });

    // 2. Smart align function for Triggers and Dependencies
    const placeWithIdealY = (nodesArr, xPos, targetRole) => {
      const withIdeal = nodesArr.map(node => {
        const connectedLinks = links.filter(l => 
          targetRole === 'source' ? l.source === node.id : l.target === node.id
        );
        let idealY = 0;
        let hasLinks = false;
        
        if (connectedLinks.length > 0) {
          const linkedYs = connectedLinks.map(l => {
            const linkedId = targetRole === 'source' ? l.target : l.source;
            return nodeCoords[linkedId]?.y;
          }).filter(y => y !== undefined);
          
          if (linkedYs.length > 0) {
            idealY = linkedYs.reduce((a,b) => a+b, 0) / linkedYs.length;
            hasLinks = true;
          }
        }
        return { node, idealY, hasLinks };
      });

      // Sort by ideal Y
      withIdeal.sort((a, b) => {
        if (!a.hasLinks && b.hasLinks) return 1;
        if (a.hasLinks && !b.hasLinks) return -1;
        return a.idealY - b.idealY;
      });

      let nextAvailableY = nodeSpacing;
      withIdeal.forEach(({ node, idealY, hasLinks }) => {
        let finalY = hasLinks ? Math.max(idealY, nextAvailableY) : nextAvailableY;
        nodeCoords[node.id] = { x: xPos, y: finalY };
        nextAvailableY = finalY + nodeSpacing;
      });
    };

    // Place Triggers (they are 'source' in links)
    placeWithIdealY(triggers, xCols.trigger, 'source');
    
    // Place Dependencies (they are 'target' in links)
    placeWithIdealY(dependencies, xCols.dependency, 'target');

    // Calculate dynamic height based on the lowest placed node
    let maxUsedY = 0;
    Object.values(nodeCoords).forEach(coord => {
      if (coord.y > maxUsedY) maxUsedY = coord.y;
    });
    const calculatedHeight = Math.max(400, maxUsedY + nodeSpacing);

    return { nodeCoords, width, height: calculatedHeight, triggers, scripts, dependencies };
  }, [parsedGraph, showTriggers, showScripts, showDatabase]);

  const { nodeCoords, width, height, triggers, scripts, dependencies } = layout;

  // Get all downstream nodes from the currently selected or hovered node
  const getDownstreamEdges = (startId) => {
    const edges = [];
    const queue = [startId];
    const visited = new Set();
    
    while (queue.length > 0) {
      const current = queue.shift();
      if (!visited.has(current)) {
        visited.add(current);
        const outbound = parsedGraph.links.filter(l => l.source === current);
        outbound.forEach(out => {
          edges.push(out);
          queue.push(out.target);
        });
      }
    }
    return edges;
  };

  const downstreamEdges = selectedNode ? getDownstreamEdges(selectedNode.id) : hoveredNode ? getDownstreamEdges(hoveredNode) : [];

  // Get full execution path (upstream + downstream) for Focus Mode
  const getConnectedEdges = (startId) => {
    const edges = [];
    const queue = [startId];
    const visited = new Set();
    
    while (queue.length > 0) {
      const current = queue.shift();
      if (!visited.has(current)) {
        visited.add(current);
        const outbound = parsedGraph.links.filter(l => l.source === current);
        outbound.forEach(out => {
          if (!edges.some(e => e.source === out.source && e.target === out.target)) edges.push(out);
          queue.push(out.target);
        });
        const inbound = parsedGraph.links.filter(l => l.target === current);
        inbound.forEach(inc => {
          if (!edges.some(e => e.source === inc.source && e.target === inc.target)) edges.push(inc);
          queue.push(inc.source);
        });
      }
    }
    return edges;
  };

  const focusEdges = selectedNode ? getConnectedEdges(selectedNode.id) : hoveredNode ? getConnectedEdges(hoveredNode) : [];

  // Render Bezier Curve Connectors
  const renderPath = (link, idx) => {
    const baseSource = nodeCoords[link.source];
    const baseTarget = nodeCoords[link.target];

    if (!baseSource || !baseTarget) return null;

    const sOffset = nodeOffsets[link.source] || { x: 0, y: 0 };
    const tOffset = nodeOffsets[link.target] || { x: 0, y: 0 };

    // Cubic Bezier parameters
    const x1 = baseSource.x + sOffset.x;
    const y1 = baseSource.y + sOffset.y;
    const x2 = baseTarget.x + tOffset.x;
    const y2 = baseTarget.y + tOffset.y;

    const controlOffset = Math.max(80, Math.abs(x2 - x1) / 2);
    const d = `M ${x1} ${y1} C ${x1 + controlOffset} ${y1}, ${x2 - controlOffset} ${y2}, ${x2} ${y2}`;
    

    // Highlight links connected to hovered or selected node's ENTIRE execution path
    const isHighlighted = focusEdges.some(e => e.source === link.source && e.target === link.target) || 
      (hoveredNode && (link.target === hoveredNode || link.source === hoveredNode)) || 
      (selectedNode && (link.target === selectedNode.id || link.source === selectedNode.id));

    const isDimmed = (hoveredNode || selectedNode) && !isHighlighted;

    let strokeColor = 'rgba(255, 255, 255, 0.12)';
    let strokeWidth = 1.5;
    let pulseClass = '';

    // If light theme is active, draw darker connectors by default
    const isLightTheme = document.documentElement.getAttribute('data-theme') === 'light';
    if (isLightTheme) {
      strokeColor = 'rgba(99, 102, 241, 0.15)';
    }

    if (isHighlighted) {
      strokeColor = 'var(--color-primary)';
      strokeWidth = 2.5;
      pulseClass = 'pipeline-pulse';
    } else if (isDimmed) {
      strokeColor = isLightTheme ? 'rgba(99, 102, 241, 0.04)' : 'rgba(255, 255, 255, 0.03)';
      strokeWidth = 1;
    }

    return (
      <g key={idx}>
        {/* Hover-receptive wider invisible path */}
        <path
          d={d}
          fill="none"
          stroke="transparent"
          strokeWidth="10"
          className="cursor-pointer"
        />
        {/* Glow vector path */}
        <path
          d={d}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={isHighlighted ? "12 12" : "none"}
          className={`transition-all duration-300 ${pulseClass} ${isHighlighted ? 'animate-flow' : ''}`}
          style={{
            filter: isHighlighted ? 'drop-shadow(0 0 6px var(--color-primary))' : 'none'
          }}
        />
      </g>
    );
  };

  const handleNodeClick = (node) => {
    if (node.isCluster) {
      setExpandedClusters(prev => {
        const next = new Set(prev);
        next.add(node.id);
        return next;
      });
      return;
    }
    setSelectedNode(selectedNode?.id === node.id ? null : node);
  };

  const containerClass = isFullScreen 
    ? "fixed inset-0 z-[100] bg-[#0a0a0a] flex flex-col overflow-y-auto animate-fade-in"
    : "w-full flex flex-col xl:flex-row gap-6 items-start animate-fade-in pb-20";

  const canvasBoardClass = isFullScreen
    ? "flex-1 dark:bg-black/35 bg-white/70 shadow-inner overflow-hidden flex flex-col relative w-full min-w-0"
    : "flex-1 glass border border-glass-border rounded-3xl dark:bg-black/35 bg-white/70 shadow-inner overflow-hidden flex flex-col relative w-full min-w-0";

  const toggleFullScreen = () => {
    if (!document.fullscreenElement) {
      if (containerRef.current?.requestFullscreen) {
        containerRef.current.requestFullscreen().catch(() => {
          setIsFullScreen(true);
        });
      } else {
        setIsFullScreen(true);
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      } else {
        setIsFullScreen(false);
        setTransform({ x: 0, y: 0, scale: 1 });
      }
    }
  };

  // Mini-Map Overlay
  const renderMiniMap = () => {
    const { nodes } = parsedGraph;
    const { nodeCoords, width, height } = layout;
    if (nodes.length === 0 || height === 0) return null;

    const scaleMap = 0.05; // 5% size
    const mw = width * scaleMap;
    const mh = height * scaleMap;

    let vw = 0, vh = 0, vx = 0, vy = 0;
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const visibleW = rect.width;
      const visibleH = rect.height;

      const viewGraphW = visibleW / transform.scale;
      const viewGraphH = visibleH / transform.scale;
      const viewGraphX = -transform.x / transform.scale;
      const viewGraphY = -transform.y / transform.scale;

      vw = viewGraphW * scaleMap;
      vh = viewGraphH * scaleMap;
      vx = viewGraphX * scaleMap;
      vy = viewGraphY * scaleMap;
    }

    return (
      <div className="absolute bottom-4 left-4 z-50 glass bg-black/60 border border-glass-border/40 rounded-xl overflow-hidden shadow-2xl no-print pointer-events-none">
        <svg width={mw} height={mh} viewBox={`0 0 ${mw} ${mh}`}>
          {nodes.map(n => {
            const coord = nodeCoords[n.id];
            if (!coord) return null;
            const nw = 230 * scaleMap;
            const nh = 64 * scaleMap;
            const nx = (coord.x - 115) * scaleMap;
            const ny = (coord.y - 32) * scaleMap;
            
            let fill = '#fff';
            if (n.type === 'trigger') fill = '#fbbf24';
            if (n.type === 'script') fill = '#a78bfa';
            if (n.type === 'dependency') fill = '#4ade80';
            
            return <rect key={n.id} x={nx} y={ny} width={nw} height={nh} fill={fill} rx={1} opacity={0.7} />;
          })}
          
          <rect 
            x={vx} y={vy} width={vw} height={vh} 
            fill="rgba(255,255,255,0.05)" 
            stroke="rgba(255,255,255,0.8)" 
            strokeWidth={1} 
          />
        </svg>
      </div>
    );
  };

  const renderCanvasControls = () => {
    return (
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-50 glass bg-black/60 border border-glass-border/40 rounded-2xl flex items-center p-1.5 shadow-2xl no-print gap-1">
        <button 
          onClick={() => {
            setNodeOffsets({});
            setTransform({ x: 0, y: 0, scale: 1 });
          }}
          className="p-2 hover:bg-white/10 rounded-xl text-text-3 hover:text-text-h transition-colors"
          title="Reset Layout"
        >
          <RotateCcw size={16} />
        </button>
        <div className="w-px h-6 bg-glass-border/40 mx-1"></div>
        <button 
          onClick={() => {
            if (containerRef.current) {
              const rect = containerRef.current.getBoundingClientRect();
              // Compute fit to screen scale and offset
              const padding = 60;
              const scale = Math.max(0.1, Math.min(
                (rect.width - padding*2) / layout.width,
                (rect.height - padding*2) / layout.height,
                1
              ));
              const x = (rect.width - layout.width * scale) / 2;
              const y = (rect.height - layout.height * scale) / 2;
              setTransform({ x, y, scale });
            }
          }}
          className="p-2 hover:bg-white/10 rounded-xl text-text-3 hover:text-text-h transition-colors"
          title="Fit to Screen"
        >
          <Maximize2 size={16} />
        </button>
        <div className="w-px h-6 bg-glass-border/40 mx-1"></div>
        <button 
          onClick={() => applyZoom(1/1.2)}
          className="p-2 hover:bg-white/10 rounded-xl text-text-3 hover:text-text-h transition-colors"
          title="Zoom Out"
        >
          <Minus size={16} />
        </button>
        <span className="text-[10px] font-mono text-text-3 px-2 min-w-[50px] text-center select-none">
          {Math.round(transform.scale * 100)}%
        </span>
        <button 
          onClick={() => applyZoom(1.2)}
          className="p-2 hover:bg-white/10 rounded-xl text-text-3 hover:text-text-h transition-colors"
          title="Zoom In"
        >
          <Plus size={16} />
        </button>
      </div>
    );
  };

  // Render raw data fields dynamically
  const renderRawDataGrid = () => {
    if (!selectedNode?.rawData) return null;

    const ignoreKeys = ['script', 'script_true', 'script_false', 'sys_id', 'name', 'sys_created_on', 'sys_created_by', 'sys_updated_on'];
    const entries = Object.entries(selectedNode.rawData)
      .filter(([k, v]) => !ignoreKeys.includes(k) && v !== null && v !== '' && v !== undefined);

    if (entries.length === 0) return null;

    return (
      <div className="bg-black/20 dark:bg-black/40 rounded-xl border border-glass-border/40 p-3">
        <div className="text-[9px] uppercase font-bold text-text-3 tracking-wider mb-2 font-mono flex items-center gap-1">
          <Database size={10} /> Raw Metadata
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          {entries.map(([key, value]) => (
            <div key={key} className="flex flex-col">
              <span className="text-[8px] uppercase tracking-widest text-text-3 font-mono truncate">{key.replace(/_/g, ' ')}</span>
              <span className="text-[10px] text-text-2 font-semibold truncate" title={String(value)}>{String(value)}</span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className={containerClass} ref={containerRef}>
      {/* SVG Canvas Board */}
      <div className={canvasBoardClass}>
        
        {/* Canvas Headers */}
        <div className="flex justify-between items-center px-4 pt-2 border-b border-glass-border/40 pb-3 no-print">
          <div className="flex items-center gap-2">
            <Activity size={15} className="text-danger" />
            <span className="text-xs font-semibold text-text-h uppercase tracking-wider font-mono">
              Impact Radius Map: <span className="text-primary font-bold">{parsedGraph.table}</span>
            </span>
          </div>
          <div className="flex items-center gap-5 text-[10px] uppercase font-bold font-mono">
            <button 
              onClick={() => setShowTriggers(!showTriggers)}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-md transition-colors ${showTriggers ? 'text-text-3 bg-black/20' : 'text-text-3/40 opacity-50'}`}
            >
              <span className={`w-2 h-2 rounded-full ${showTriggers ? 'bg-warning' : 'bg-gray-600'}`}></span> Triggers
            </button>
            <button 
              onClick={() => setShowScripts(!showScripts)}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-md transition-colors ${showScripts ? 'text-text-3 bg-black/20' : 'text-text-3/40 opacity-50'}`}
            >
              <span className={`w-2 h-2 rounded-full ${showScripts ? 'bg-primary' : 'bg-gray-600'}`}></span> Scripts
            </button>
            <button 
              onClick={() => setShowDatabase(!showDatabase)}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-md transition-colors ${showDatabase ? 'text-text-3 bg-black/20' : 'text-text-3/40 opacity-50'}`}
            >
              <span className={`w-2 h-2 rounded-full ${showDatabase ? 'bg-success' : 'bg-gray-600'}`}></span> Database
            </button>
            <div className="w-px h-4 bg-glass-border mx-1"></div>
            <button 
              onClick={toggleFullScreen}
              className="p-1.5 hover:bg-black/20 rounded-md transition-colors text-text-3 hover:text-primary"
              title="Toggle Full Screen"
            >
              {isFullScreen ? <Minimize size={14} /> : <Maximize size={14} />}
            </button>
          </div>
        </div>

        {/* Board grid overlay */}
        <div 
          className={
            isFullScreen 
              ? "relative flex-1 bg-grid-pattern w-full overflow-hidden"
              : "relative flex-1 bg-grid-pattern w-full overflow-x-auto overflow-y-hidden"
          }
          style={
            isFullScreen
              ? { height: height + 'px', touchAction: 'none', cursor: isDragging ? 'grabbing' : 'grab' }
              : { height: height + 'px' }
          }
          onPointerDown={isFullScreen ? (e) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            if (e.target.closest('.node-element')) return; // Do not intercept clicks on nodes
            setIsDragging(true);
            dragStart.current = { x: e.clientX - transform.x, y: e.clientY - transform.y };
            e.currentTarget.setPointerCapture(e.pointerId);
          } : undefined}
          onPointerMove={isFullScreen ? (e) => {
            if (!isDragging) return;
            setTransform(prev => ({
              ...prev,
              x: e.clientX - dragStart.current.x,
              y: e.clientY - dragStart.current.y
            }));
          } : undefined}
          onPointerUp={isFullScreen ? (e) => {
            setIsDragging(false);
            e.currentTarget.releasePointerCapture(e.pointerId);
          } : undefined}
          onPointerCancel={isFullScreen ? (e) => {
            setIsDragging(false);
            e.currentTarget.releasePointerCapture(e.pointerId);
          } : undefined}
          onWheel={isFullScreen ? (e) => {
            // Smoother scaling: use Math.exp on deltaY to normalize trackpad vs mouse wheel
            const factor = Math.exp(-e.deltaY * 0.001);
            
            const svgRect = e.currentTarget.getBoundingClientRect();
            const mouseX = e.clientX - svgRect.left;
            const mouseY = e.clientY - svgRect.top;

            setTransform(prev => {
              let newScale = prev.scale * factor;
              newScale = Math.max(0.1, Math.min(newScale, 5));
              const actualFactor = newScale / prev.scale;

              return {
                x: mouseX - (mouseX - prev.x) * actualFactor,
                y: mouseY - (mouseY - prev.y) * actualFactor,
                scale: newScale
              };
            });
          } : undefined}
        >
          <svg 
            width={isFullScreen ? "100%" : width}
            style={isFullScreen ? { minWidth: '100%', minHeight: '100%' } : { minWidth: '100%', height: height + 'px' }}
            viewBox={isFullScreen ? undefined : `0 0 ${width} ${height}`}
            className="select-none outline-none"
          >
            <g transform={isFullScreen ? `translate(${transform.x}, ${transform.y}) scale(${transform.scale})` : undefined}>
            {/* Draw Path Links First to render behind nodes */}
            {parsedGraph.links.map((link, idx) => renderPath(link, idx))}

            {/* Draw Node Objects */}
            {parsedGraph.nodes.map((node) => {
              const coord = nodeCoords[node.id];
              if (!coord) return null;

              const nodeWidth = 230;
              const nodeHeight = 64;
              const x = coord.x - nodeWidth / 2;
              const y = coord.y - nodeHeight / 2;

              const isSelected = selectedNode?.id === node.id;
              const isHovered = hoveredNode === node.id;
              const isHighlighted = focusEdges.some(e => e.source === node.id || e.target === node.id) || isSelected;
              const isDimmed = (hoveredNode || selectedNode) && !isHighlighted;
              
              let borderClass = 'border-glass-border bg-black/45 dark:bg-black/60';
              let shadowStyle = {};

              // High-fidelity active glowing borders
              if (isSelected) {
                borderClass = 'border-primary bg-primary/10';
                shadowStyle = { boxShadow: '0 0 15px var(--color-primary-glow)' };
              } else if (isHovered) {
                borderClass = 'border-primary/50 bg-glass-surface-hover';
              }

              // Light Theme Overrides
              const isLightTheme = document.documentElement.getAttribute('data-theme') === 'light';
              if (isLightTheme) {
                if (isSelected) {
                  borderClass = 'border-primary bg-primary/[0.06]';
                } else if (isHovered) {
                  borderClass = 'border-primary/50 bg-white/95';
                } else {
                  borderClass = 'border-glass-border bg-white/70';
                }
              }

              if (isDimmed) {
                borderClass += ' opacity-10 grayscale border-transparent shadow-none';
              }

              const IconComponent = node.icon || HelpCircle;

              return (
                <foreignObject 
                  key={node.id} 
                  x={x} 
                  y={y - 36} 
                  width={nodeWidth} 
                  height={nodeHeight + 36}
                  className="overflow-visible"
                >
                  <div className="relative w-full h-full flex flex-col justify-end">
                    
                    {/* Smart Node Tooltip */}
                    {isHovered && (
                      <div className="absolute top-0 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-black/80 backdrop-blur-md border border-glass-border/60 rounded-xl p-1 animate-fade-in-up shadow-xl pointer-events-auto z-10">
                        {node.scriptBody && (
                          <button 
                            onClick={(e) => { 
                              e.stopPropagation(); 
                              navigator.clipboard.writeText(node.scriptBody); 
                            }}
                            className="p-1.5 hover:bg-white/10 rounded-md text-text-3 hover:text-text-h transition-colors"
                            title="Copy Script"
                          >
                            <Copy size={12} />
                          </button>
                        )}
                        <button 
                          onClick={(e) => { 
                            e.stopPropagation(); 
                            handleNodeClick(node); 
                          }}
                          className="p-1.5 hover:bg-white/10 rounded-md text-text-3 hover:text-primary transition-colors"
                          title="Focus Node"
                        >
                          <Scan size={12} />
                        </button>
                      </div>
                    )}

                    {/* Main Node Element */}
                    <div 
                      onMouseEnter={() => setHoveredNode(node.id)}
                      onMouseLeave={() => setHoveredNode(null)}
                      onPointerDown={(e) => {
                        if (!isFullScreen || e.button !== 0) return;
                        e.stopPropagation();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        nodeDragStart.current = {
                          id: node.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          initialOffsetX: offset.x,
                          initialOffsetY: offset.y
                        };
                        isNodeDragging.current = false;
                      }}
                      onPointerMove={(e) => {
                        if (nodeDragStart.current?.id === node.id) {
                          e.stopPropagation();
                          const dx = (e.clientX - nodeDragStart.current.startX) / transform.scale;
                          const dy = (e.clientY - nodeDragStart.current.startY) / transform.scale;
                          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
                            isNodeDragging.current = true;
                          }
                          setNodeOffsets(prev => ({
                            ...prev,
                            [node.id]: {
                              x: nodeDragStart.current.initialOffsetX + dx,
                              y: nodeDragStart.current.initialOffsetY + dy
                            }
                          }));
                        }
                      }}
                      onPointerUp={(e) => {
                        if (nodeDragStart.current?.id === node.id) {
                          e.stopPropagation();
                          e.currentTarget.releasePointerCapture(e.pointerId);
                          nodeDragStart.current = null;
                        }
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!isNodeDragging.current) {
                          handleNodeClick(node);
                        }
                        isNodeDragging.current = false;
                      }}
                      style={shadowStyle}
                      className={`node-element h-[64px] flex items-center gap-2.5 px-3 py-2 border rounded-2xl w-full text-left transition-all duration-200 cursor-pointer pointer-events-auto select-none ${borderClass}`}
                    >
                    <div className={`p-1.5 rounded-lg shrink-0 ${isLightTheme ? 'bg-primary/[0.07]' : 'bg-black/35'} ${node.color || 'text-primary'}`}>
                      <IconComponent size={14} className={isHovered ? 'animate-pulse' : ''} />
                    </div>
                    
                    <div className="min-w-0 flex-1 flex flex-col justify-center">
                      <div className="text-[11px] font-semibold text-text-h truncate font-sans leading-tight">
                        {node.name}
                      </div>
                      <div className="text-[9px] text-text-3 font-mono truncate mt-0.5 capitalize">
                        {node.type}
                      </div>
                    </div>

                    {isSelected && (
                      <div className="w-1.5 h-1.5 rounded-full bg-primary animate-ping shrink-0" />
                    )}
                  </div>
                </div>
                </foreignObject>
              );
            })}
            </g>
          </svg>
        </div>

        {/* Render Mini-Map */}
        {isFullScreen && renderMiniMap()}

        {/* Render Canvas Controls */}
        {isFullScreen && renderCanvasControls()}

        {/* Interactive hint */}
        <div className="px-4 py-2 border-t border-glass-border/30 text-[10px] text-text-3 text-center no-print">
          💡 Click any node block to inspect scripts, GlideRecord parameters, and call details.
        </div>
      </div>
      
      {/* Details Inspector Panel */}
      {(!isFullScreen || selectedNode) && (
        <div className={
          isFullScreen
            ? "fixed bottom-6 right-6 w-[320px] z-[110] glass border border-glass-border rounded-3xl p-4 flex flex-col gap-3 bg-black/90 backdrop-blur-2xl shadow-[0_0_40px_rgba(0,0,0,0.8)] max-h-[60vh] overflow-y-auto"
            : "w-full xl:w-[350px] shrink-0 glass border border-glass-border rounded-3xl p-5 flex flex-col gap-4 bg-black/10 sticky top-6"
        }>
          <h4 className="text-xs font-semibold text-text-h uppercase tracking-wider font-mono border-b border-glass-border/40 pb-2">
            Node Details Inspector
          </h4>

          {selectedNode ? (
            <div className="flex-1 flex flex-col justify-between space-y-4 animate-fade-in-up">
              <div className="space-y-4">
                <div className="flex items-start gap-2.5">
                  <div className={`p-2 rounded-xl bg-glass-surface ${selectedNode.color || 'text-primary'}`}>
                    <InspectorIcon size={16} />
                  </div>
                  <div>
                    <h5 className="text-xs font-semibold text-text-h break-all">{selectedNode.name}</h5>
                    <span className="text-[9px] uppercase tracking-widest font-mono text-primary font-bold mt-0.5 block">{selectedNode.type}</span>
                  </div>
                </div>

                {/* Impact Radius Risk Score */}
                <div className={`p-3 rounded-xl border flex justify-between items-center ${
                  downstreamEdges.length > 2 
                    ? 'text-danger border-danger/30 bg-danger/10 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                    : downstreamEdges.length > 0 
                    ? 'text-warning border-warning/30 bg-warning/10' 
                    : 'text-success border-success/30 bg-success/10'
                }`}>
                  <div>
                    <div className="text-[9px] uppercase tracking-widest font-bold mb-0.5 opacity-80">Blast Radius</div>
                    <div className="text-sm font-bold">{downstreamEdges.length} Downstream Nodes</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {downstreamEdges.length > 2 && <AlertTriangle size={14} />}
                    <span className="text-xs font-bold uppercase tracking-wider">
                      {downstreamEdges.length > 2 ? 'HIGH' : downstreamEdges.length > 0 ? 'MEDIUM' : 'LOW'} RISK
                    </span>
                  </div>
                </div>

                <div className="p-3.5 bg-black/25 dark:bg-black/45 rounded-xl border border-glass-border/60 text-xs font-light leading-relaxed text-text-2">
                  <div className="text-[9px] uppercase font-bold text-text-3 tracking-wider mb-1 font-mono flex items-center gap-1">
                    <Info size={10} /> Explanation
                  </div>
                  {selectedNode.detail}
                </div>

                {renderRawDataGrid()}

                {selectedNode.scriptBody && (
                  <div className="flex-1 flex flex-col min-h-[160px] max-h-[220px]">
                    <div className="text-[9px] uppercase font-bold text-text-3 tracking-wider mb-1.5 font-mono flex items-center gap-1">
                      <Code size={10} /> Script Source
                    </div>
                    <div className="flex-1 bg-black/45 dark:bg-black/60 rounded-xl p-3.5 border border-glass-border/60 font-mono text-[10px] overflow-auto select-text leading-normal max-h-[180px]">
                      <pre className="text-text-2 whitespace-pre-wrap word-break-all">{selectedNode.scriptBody}</pre>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-glass-border/30 flex flex-col gap-2">
                <button 
                  onClick={() => {
                    const event = new CustomEvent('open-copilot', { 
                      detail: { 
                        table: parsedGraph.table, 
                        ruleName: selectedNode.name, 
                        script: selectedNode.scriptBody,
                        description: `Help me understand this node's blast radius. Downstream edges: ${downstreamEdges.length}`
                      } 
                    });
                    window.dispatchEvent(event);
                  }}
                  className="w-full clay-btn-primary py-2 rounded-xl text-[10px] font-bold uppercase tracking-wider cursor-pointer flex items-center justify-center gap-2"
                >
                  <Sparkles size={12} /> Ask Copilot About Node
                </button>
                <button 
                  onClick={() => setSelectedNode(null)}
                  className="w-full btn-secondary py-2 rounded-xl text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                >
                  Close Inspector
                </button>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-text-3">
              <HelpCircle size={28} className="opacity-30 mb-2 animate-bounce-soft" />
              <p className="text-xs font-light">Select a workflow node in the canvas map to investigate its internal scripting, triggers, and dependencies.</p>
            </div>
          )}
        </div>
      )}

      {/* Local Command Palette for Fullscreen */}
      {isFullScreen && (
        <CommandPalette 
          isOpen={isPaletteOpen} 
          onClose={() => setIsPaletteOpen(false)} 
          onToggleTheme={() => {
            const current = document.documentElement.getAttribute('data-theme');
            document.documentElement.setAttribute('data-theme', current === 'light' ? 'dark' : 'light');
          }}
          isConnected={true} 
        />
      )}
    </div>
  );
}
