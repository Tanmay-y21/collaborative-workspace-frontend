import React, { useState, useRef, useEffect } from 'react';
import Editor from '@monaco-editor/react';
import { io } from 'socket.io-client';
import { Code, Terminal, Play, Folder, Users, User, Edit3, Trash2, Share2, Check, LogIn, Sparkles } from 'lucide-react';

const STARTER_CODE = {
  javascript: `// LiveDebug Collaborative Workspace\nfunction solution() {\n  console.log("Welcome to your interview session.");\n}\n\nsolution();\n`,
  python: `# LiveDebug Collaborative Workspace\ndef solution():\n    print("Welcome to your interview session.")\n\nsolution()\n`,
  cpp: `#include <iostream>\n\nint main() {\n    std::cout << "Welcome to your interview session." << std::endl;\n    return 0;\n}`
};

const SERVER_URL = import.meta.env.VITE_BACKEND_URL || 'https://livedebug-backend.onrender.com';

export default function App() {
  const [viewMode, setViewMode] = useState('editor');
  const [language, setLanguage] = useState('javascript');
  const [code, setCode] = useState(STARTER_CODE.javascript);
  const [output, setOutput] = useState('Terminal ready. Run your script to view execution metrics...');
  const [roomId, setRoomId] = useState('');
  const [username, setUsername] = useState('');
  const [showModal, setShowModal] = useState(true);
  const [nameInput, setNameInput] = useState('');
  const [usersList, setUsersList] = useState([]);
  const [copied, setCopied] = useState(false);
  const [isServerConnected, setIsServerConnected] = useState(false);
  const [myColor, setMyColor] = useState('#61afef');

  const [aiHint, setAiHint] = useState('');
  const [aiStatus, setAiStatus] = useState('');

  const socketRef = useRef(null);
  const isIncomingUpdate = useRef(false);
  const canvasRef = useRef(null);
  const isDrawing = useRef(false);
  const lastPos = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    let currentRoomId = searchParams.get('room');
    if (!currentRoomId) {
      currentRoomId = Math.random().toString(36).substring(2, 9);
      searchParams.set('room', currentRoomId);
      window.history.pushState(null, '', `${window.location.pathname}?${searchParams.toString()}`);
    }
    setRoomId(currentRoomId);
  }, []);

  // Socket Lifecycle Management Loop
  useEffect(() => {
    if (!username) return;

    socketRef.current = io(SERVER_URL);

    socketRef.current.on('connect', () => {
      setIsServerConnected(true);
      socketRef.current.emit('join-room', { roomId, username });
    });

    socketRef.current.on('disconnect', () => {
      setIsServerConnected(false);
    });

    socketRef.current.on('code-sync', (incomingCode) => {
      isIncomingUpdate.current = true;
      setCode(incomingCode);
    });

    socketRef.current.on('room-presence-update', (currentUsersInRoom) => {
      setUsersList(currentUsersInRoom);
      const self = currentUsersInRoom.find(u => u.username === username);
      if (self) setMyColor(self.color);
    });

    socketRef.current.on('draw-sync', (stroke) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      
      // Convert incoming relative coordinates back into absolute local pixels
      const x0 = stroke.x0 * canvas.width;
      const y0 = stroke.y0 * canvas.height;
      const x1 = stroke.x1 * canvas.width;
      const y1 = stroke.y1 * canvas.height;
      
      drawOnCanvas(x0, y0, x1, y1, stroke.color);
    });

    socketRef.current.on('clear-canvas-sync', () => {
      localClearCanvas(false);
    });

    socketRef.current.on('ai-status-update', ({ status, message }) => {
      setAiStatus(status);
      setAiHint(message);
    });

    socketRef.current.on('ai-hint-received', ({ hint }) => {
      setAiStatus('');
      setAiHint(hint);
    });

    // Cleanup: Remove listeners and close socket connection on teardown
    return () => {
      if (socketRef.current) {
        socketRef.current.off('connect');
        socketRef.current.off('disconnect');
        socketRef.current.off('code-sync');
        socketRef.current.off('room-presence-update');
        socketRef.current.off('draw-sync');
        socketRef.current.off('clear-canvas-sync');
        socketRef.current.off('ai-status-update');
        socketRef.current.off('ai-hint-received');
        socketRef.current.disconnect();
      }
    };
  }, [username, roomId]);

  const handleJoinSession = (e) => {
    e.preventDefault();
    if (!nameInput.trim()) return;
    setUsername(nameInput.trim());
    setShowModal(false);
  };

  useEffect(() => {
    if (viewMode === 'whiteboard' && canvasRef.current) {
      const canvas = canvasRef.current;
      canvas.width = canvas.parentElement.clientWidth - 32;
      canvas.height = canvas.parentElement.clientHeight - 80;
    }
  }, [viewMode]);

  const drawOnCanvas = (x0, y0, x1, y1, color) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.closePath();
  };

  const handleMouseDown = (e) => {
    if (viewMode !== 'whiteboard') return;
    isDrawing.current = true;
    const rect = canvasRef.current.getBoundingClientRect();
    lastPos.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handleMouseMove = (e) => {
    if (!isDrawing.current || viewMode !== 'whiteboard') return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const currentX = e.clientX - rect.left;
    const currentY = e.clientY - rect.top;

    drawOnCanvas(lastPos.current.x, lastPos.current.y, currentX, currentY, myColor);

    if (socketRef.current) {
      // Send normalized ratio scales to account for varying client aspect ratios
      const strokeData = {
        x0: lastPos.current.x / canvas.width,
        y0: lastPos.current.y / canvas.height,
        x1: currentX / canvas.width,
        y1: currentY / canvas.height,
        color: myColor
      };
      socketRef.current.emit('draw-stroke', { roomId, strokeData });
    }
    lastPos.current = { x: currentX, y: currentY };
  };

  const handleMouseUpOrLeave = () => {
    isDrawing.current = false;
  };

  const localClearCanvas = (shouldEmit = true) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (shouldEmit && socketRef.current) {
      socketRef.current.emit('clear-canvas', roomId);
    }
  };

  const handleEditorChange = (value) => {
    setCode(value);
    if (!isIncomingUpdate.current && socketRef.current) {
      socketRef.current.emit('code-update', { roomId, code: value });
    }
    isIncomingUpdate.current = false;
  };

  const handleLanguageChange = (e) => {
    const targetLang = e.target.value;
    setLanguage(targetLang);
    const newCode = STARTER_CODE[targetLang];
    setCode(newCode);
    
    if (socketRef.current) {
      socketRef.current.emit('code-update', { roomId, code: newCode });
    }
  };

  const copyRoomLink = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const askForAIHint = () => {
    if (socketRef.current) {
      socketRef.current.emit('request-ai-hint', { roomId, code, language });
    }
  };

  const simulateExecution = () => {
    if (language !== 'javascript') {
      setOutput(`[Engine Status]: Multi-language cross-compilers require dedicated execution sandboxes.\nRunning local JS compilation fallback instead.`);
      return;
    }
    setOutput('Compiling structural matrix output...');
    let logs = [];
    const oldLog = console.log;
    console.log = (...args) => logs.push(args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' '));
    try {
      new Function(code)();
      setOutput(logs.length > 0 ? logs.join('\n') : 'Process executed successfully with 0 return errors.');
    } catch (e) {
      setOutput(`SyntaxException Error: ${e.message}`);
    } finally {
      console.log = oldLog;
    }
  };

  return (
    <div style={styles.appContainer}>
      {showModal && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalCard}>
            <div style={styles.modalHeader}>
              <Code size={28} color="#61afef" />
              <h2 style={styles.modalTitle}>Join LiveDebug Room</h2>
            </div>
            <p style={styles.modalSubtitle}>Enter your name to connect to the real-time pair programming dashboard session.</p>
            <form onSubmit={handleJoinSession} style={styles.modalForm}>
              <input 
                type="text" 
                placeholder="Name or Alias (e.g., Interviewer)" 
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                style={styles.modalInput}
                autoFocus
                required
              />
              <button type="submit" style={styles.modalBtn}>
                <LogIn size={16} /> Enter Workspace
              </button>
            </form>
          </div>
        </div>
      )}

      <header style={styles.navbar}>
        <div style={styles.logoGroup}>
          <Code size={22} color="#61afef" />
          <h1 style={styles.title}>LiveDebug</h1>
          <span style={{...styles.serverIndicator, backgroundColor: isServerConnected ? '#98c379' : '#e06c75'}} title={isServerConnected ? "Connected to Sync Engine" : "Offline"} />
        </div>

        <div style={styles.viewToggles}>
          <button onClick={() => setViewMode('editor')} style={{...styles.toggleBtn, backgroundColor: viewMode === 'editor' ? '#2c313c' : 'transparent', color: viewMode === 'editor' ? '#fff' : '#abb2bf'}}>
            <Code size={14} /> Code
          </button>
          <button onClick={() => setViewMode('whiteboard')} style={{...styles.toggleBtn, backgroundColor: viewMode === 'whiteboard' ? '#2c313c' : 'transparent', color: viewMode === 'whiteboard' ? '#fff' : '#abb2bf'}}>
            <Edit3 size={14} /> Whiteboard
          </button>
        </div>
        
        <div style={styles.controls}>
          <select value={language} onChange={handleLanguageChange} style={styles.select}>
            <option value="javascript">JavaScript</option>
            <option value="python">Python</option>
            <option value="cpp">C++</option>
          </select>
          <button onClick={copyRoomLink} style={styles.shareBtn}>
            {copied ? <Check size={14} color="#98c379" /> : <Share2 size={14} />}
            {copied ? 'Copied!' : 'Invite'}
          </button>
          <button onClick={simulateExecution} style={styles.runButton}>
            <Play size={14} fill="#282c34" /> Run
          </button>
        </div>
      </header>

      <div style={styles.workspace}>
        <aside style={styles.sidebar}>
          <div style={styles.sidebarSection}>
            <div style={styles.sectionHeader}><Folder size={12} /> <span>Explorer</span></div>
            <div style={styles.fileItemActive}>
              <Code size={13} color="#61afef" />
              <span>index.{language === 'javascript' ? 'js' : language === 'python' ? 'py' : 'cpp'}</span>
            </div>
          </div>

          <div style={styles.sidebarSection}>
            <div style={styles.sectionHeader}><Users size={12} /> <span>Active Peers ({usersList.length})</span></div>
            <div style={styles.userRosterContainer}>
              {usersList.map((user, idx) => (
                <div key={idx} style={styles.userBadgeRow}>
                  <div style={{ ...styles.avatarDot, backgroundColor: user.color }}><User size={10} color="#21252b" /></div>
                  <span style={styles.userBadgeLabel}>{user.username} {user.username === username ? '(You)' : ''}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={styles.sidebarSection}>
            <div style={styles.sectionHeader}>
              <Sparkles size={12} color="#e5c07b" /> <span>AI Interviewer</span>
            </div>
            <button 
              onClick={askForAIHint} 
              disabled={aiStatus === 'generating'}
              style={{
                ...styles.modalBtn, 
                backgroundColor: '#e5c07b', 
                fontSize: '11px', 
                padding: '8px', 
                cursor: aiStatus === 'generating' ? 'not-allowed' : 'pointer',
                opacity: aiStatus === 'generating' ? 0.6 : 1,
                color: '#282c34',
                marginTop: '4px'
              }}
            >
              {aiStatus === 'generating' ? 'Analyzing Code...' : 'Request Architectural Hint'}
            </button>
            {aiHint && (
              <div style={{
                backgroundColor: '#1e1e1e', 
                padding: '12px', 
                borderRadius: '4px', 
                fontSize: '12px', 
                lineHeight: '1.5', 
                color: aiStatus === 'error' ? '#e06c75' : '#e5c07b',
                border: '1px solid #3e4451',
                maxHeight: '220px',
                overflowY: 'auto',
                whiteSpace: 'pre-wrap',
                fontFamily: 'inherit'
              }}>
                {aiHint}
              </div>
            )}
          </div>
        </aside>

        <main style={styles.editorContainer}>
          {viewMode === 'editor' ? (
            <div style={styles.editorPanel}>
              <Editor
                height="100%"
                theme="vs-dark"
                language={language}
                value={code}
                onChange={handleEditorChange}
                options={{ fontSize: 13, minimap: { enabled: false }, wordWrap: 'on', automaticLayout: true, fontFamily: 'Fira Code, Menlo, monospace' }}
              />
            </div>
          ) : (
            <div style={styles.whiteboardPanel}>
              <div style={styles.whiteboardToolbar}>
                <span style={styles.toolbarTitle}>Shared Architecture Canvas</span>
                <button onClick={() => localClearCanvas(true)} style={styles.clearBtn}>
                  <Trash2 size={13} /> Clear Layout
                </button>
              </div>
              <canvas
                ref={canvasRef}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUpOrLeave}
                onMouseLeave={handleMouseUpOrLeave}
                style={styles.canvasElement}
              />
            </div>
          )}
          
          <div style={styles.terminalPanel}>
            <div style={styles.terminalHeader}><Terminal size={12} /> <span>Terminal console</span></div>
            <pre style={styles.terminalOutput}>{output}</pre>
          </div>
        </main>
      </div>
    </div>
  );
}

// ... styles object remains identical to the original layout block ...
const styles = {
  appContainer: { display: 'flex', flexDirection: 'column', height: '100vh', backgroundColor: '#181a1f', color: '#abb2bf', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' },
  modalOverlay: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.75)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' },
  modalCard: { backgroundColor: '#21252b', width: '400px', padding: '24px', borderRadius: '8px', border: '1px solid #3e4451', boxShadow: '0 8px 24px rgba(0,0,0,0.5)' },
  modalHeader: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' },
  modalTitle: { color: '#fff', fontSize: '18px', fontWeight: '600', margin: 0 },
  modalSubtitle: { color: '#5c6370', fontSize: '13px', margin: '0 0 20px 0', lineHeight: '1.4' },
  modalForm: { display: 'flex', flexDirection: 'column', gap: '12px' },
  modalInput: { backgroundColor: '#1e1e1e', border: '1px solid #3e4451', borderRadius: '4px', padding: '10px 12px', color: '#fff', fontSize: '14px', outline: 'none' },
  modalBtn: { backgroundColor: '#61afef', color: '#282c34', fontWeight: 'bold', border: 'none', borderRadius: '4px', padding: '10px', fontSize: '14px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' },
  navbar: { height: '50px', backgroundColor: '#21252b', borderBottom: '1px solid #181a1f', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 16px', boxSizing: 'border-box', zIndex: 10 },
  logoGroup: { display: 'flex', alignItems: 'center', gap: '8px' },
  title: { fontSize: '15px', fontWeight: '600', color: '#fff', margin: 0, letterSpacing: '0.3px' },
  serverIndicator: { width: '6px', height: '6px', borderRadius: '50%', marginLeft: '4px' },
  viewToggles: { display: 'flex', backgroundColor: '#181a1f', padding: '3px', borderRadius: '6px', gap: '2px' },
  toggleBtn: { display: 'flex', alignItems: 'center', gap: '6px', border: 'none', padding: '5px 12px', fontSize: '12px', fontWeight: '500', borderRadius: '4px', cursor: 'pointer' },
  controls: { display: 'flex', alignItems: 'center', gap: '8px' },
  select: { backgroundColor: '#282c34', color: '#abb2bf', border: '1px solid #3e4451', borderRadius: '4px', padding: '4px 8px', fontSize: '12px', cursor: 'pointer', outline: 'none' },
  shareBtn: { display: 'flex', alignItems: 'center', gap: '6px', backgroundColor: '#2c313c', color: '#abb2bf', border: '1px solid #3e4451', padding: '5px 12px', borderRadius: '4px', fontSize: '12px', cursor: 'pointer' },
  runButton: { backgroundColor: '#98c379', color: '#282c34', border: 'none', borderRadius: '4px', padding: '5px 14px', fontWeight: '600', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' },
  workspace: { display: 'flex', flex: 1, overflow: 'hidden' },
  sidebar: { width: '220px', backgroundColor: '#21252b', borderRight: '1px solid #181a1f', padding: '12px', display: 'flex', flexDirection: 'column', gap: '20px', boxSizing: 'border-box' },
  sidebarSection: { display: 'flex', flexDirection: 'column', gap: '6px' },
  sectionHeader: { fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#5c6370', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' },
  fileItemActive: { backgroundColor: '#2c313c', padding: '6px 10px', borderRadius: '4px', fontSize: '12px', color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' },
  userRosterContainer: { display: 'flex', flexDirection: 'column', gap: '4px' },
  userBadgeRow: { display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 6px', backgroundColor: '#1e1e1e', borderRadius: '4px' },
  avatarDot: { width: '14px', height: '14px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  userBadgeLabel: { fontSize: '12px', color: '#abb2bf', fontWeight: '500', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  editorContainer: { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', backgroundColor: '#282c34' },
  editorPanel: { flex: 7, height: '100%', paddingTop: '4px' },
  whiteboardPanel: { flex: 7, display: 'flex', flexDirection: 'column', padding: '16px', boxSizing: 'border-box', height: '100%' },
  whiteboardToolbar: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' },
  toolbarTitle: { fontSize: '13px', color: '#fff', fontWeight: '500' },
  clearBtn: { display: 'flex', alignItems: 'center', gap: '4px', backgroundColor: '#e06c75', color: '#282c34', border: 'none', padding: '4px 10px', borderRadius: '4px', fontSize: '11px', fontWeight: '700', cursor: 'pointer' },
  canvasElement: { backgroundColor: '#1e1e1e', borderRadius: '4px', border: '1px solid #3e4451', cursor: 'crosshair' },
  terminalPanel: { flex: 3, backgroundColor: '#14161a', borderTop: '1px solid #21252b', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  terminalHeader: { backgroundColor: '#1c1e24', padding: '6px 16px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '6px', color: '#5c6370', borderBottom: '1px solid #14161a', textTransform: 'uppercase', letterSpacing: '0.3px', fontWeight: '600' },
  terminalOutput: { margin: 0, padding: '12px 16px', fontSize: '12px', fontFamily: 'Fira Code, Menlo, monospace', color: '#98c379', overflowY: 'auto', flex: 1, whiteSpace: 'pre-wrap', lineHeight: '1.5' }
};