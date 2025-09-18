# BotLobby Manager

An Electron application designed to manage multiple browser views for gaming sessions. It provides synchronization capabilities, macro functionality, and control panels for managing multiple game instances simultaneously.

## Features

### Synchronization System
- **View Selection and Management**: Easily select and manage multiple browser views
- **Synchronized Scrolling**: Scroll actions are mirrored across all synchronized views
- **Keyboard Synchronization**: Keyboard inputs are sent to all synchronized views
- **Group Management**: Organize views into functional groups

### Macro System
- **Predefined Macro Functions**: 
  - Multi-Search (R key)
  - Abandon Next (Escape, Tab x2, Enter)
  - Fullscreen Toggle (F11)
  - Auto Drop
  - AFK Host Toggle
  - AFK Player Toggle
  - AFK Host + Player Toggle
- **Random Movement Simulation**: Automated movement patterns with WASD+F combinations
- **Visual Feedback**: Clear indication of active/inactive macro states

### Control Panel
- **Sync Panel**: Coordinate and manage view synchronization
- **Macro Panel**: Configure and execute macros
- **Settings Panel**: Configure application and server settings
- **Reload All Button**: Refresh all browser views simultaneously
- **Game-Specific Control Bars**: Specialized interfaces for Multiplayer and Warzone modes

## Technical Details

### System Requirements
- **Operating System**: Windows (x64)
- **Runtime**: Node.js and Electron 29.0.1

### Project Structure
- **src/main**: Contains the main Electron process code
- **src/renderer**: Contains HTML, CSS, and JS for UI components
- **src/license**: License management functionality
- **src/source**: Image assets for the application

### Key Components
- **Main Process** (src/main/main.js): Application entry point
- **Selection Window** (selectionWindow.js): Initial configuration interface
- **Main View Window** (mainViewWindow.js): Manages multiple browser views
- **Macro System** (macro.js): Handles macro functionality
- **UI Panels**:
  - syncPanel.html: Synchronization panel
  - macroPanel.html: Macro configuration
  - settings.html: Application settings
  - controlbarMultiplayer.html/controlbarWarzone.html: Game-specific controls

## Installation and Usage

### Installation
```bash
# Clone the repository
git clone [repository-url]

# Navigate to the project directory
cd [project-directory]

# Install dependencies
npm install
```

### Running the Application
```bash
# Start in development mode
npm start

# Start with debug mode
npm run dev
```

### Building for Distribution
```bash
# Build the application
npm run build

# Create distribution for Windows
npm run dist
```

## Configuration

### Build Configuration
- **Target**: Windows x64 portable application
- **Product Name**: JohnnyG-BotLobby-Manager@v69
- **AppID**: com.6truc.botlobby.manager

### Server Configuration
- **Region Selection**: Configure server region
- **Bitrate Configuration**: Separate settings for host and player
- **Settings Persistence**: Configuration stored via electron-store

## Performance Optimizations

### Speed Optimizations
1. **View Filtering**: Efficient validation with early returns
2. **Error Handling**: Non-blocking individual view failures
3. **Async Operations**: Proper promise handling
4. **Memory Management**: Cleanup of destroyed views
5. **Batch Operations**: Efficient bulk view operations

### Reliability Improvements
1. **Multiple Fallbacks**: Ensures functions always work
2. **Comprehensive Validation**: 3-layer view checking
3. **Graceful Degradation**: Continues working even with some failures
4. **Enhanced Logging**: Clear troubleshooting information

## License
ISC License