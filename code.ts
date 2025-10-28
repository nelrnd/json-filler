// Show the plugin UI
figma.showUI(__html__, { width: 400, height: 300 });

// Helper function to get nested value from object using dot notation
function getNestedValue(obj: any, path: string): any {
  const keys = path.split('.');
  let current = obj;
  
  for (const key of keys) {
    if (current && typeof current === 'object' && key in current) {
      current = current[key];
    } else {
      return undefined;
    }
  }
  
  return current;
}

// Helper function to find all text nodes within a node (in tree order)
function findTextNodes(node: SceneNode): TextNode[] {
  const textNodes: TextNode[] = [];
  
  if (node.type === 'TEXT') {
    textNodes.push(node);
  }
  
  if ('children' in node) {
    for (const child of node.children) {
      textNodes.push(...findTextNodes(child));
    }
  }
  
  return textNodes;
}

// Group text nodes by their layer names
function groupTextNodesByName(textNodes: TextNode[]): Map<string, TextNode[]> {
  const groups = new Map<string, TextNode[]>();
  
  for (const textNode of textNodes) {
    const name = textNode.name;
    if (!groups.has(name)) {
      groups.set(name, []);
    }
    groups.get(name)!.push(textNode);
  }
  
  return groups;
}

// Check if a path points to an array in the JSON
function isArrayPath(obj: any, path: string): boolean {
  const keys = path.split('.');
  let current = obj;
  
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    if (current && typeof current === 'object' && key in current) {
      current = current[key];
    } else {
      return false;
    }
  }
  
  const lastKey = keys[keys.length - 1];
  if (current && typeof current === 'object' && lastKey in current) {
    return Array.isArray(current[lastKey]);
  }
  
  return false;
}

// Get the array from a path (e.g., "services" returns the services array)
function getArray(obj: any, path: string): any[] | undefined {
  const value = getNestedValue(obj, path);
  return Array.isArray(value) ? value : undefined;
}

// Get value from array item using remaining path
// E.g., arrayItem = {title: "Test", desc: "..."}, remainingPath = "title" -> "Test"
function getValueFromArrayItem(arrayItem: any, remainingPath: string): any {
  if (!remainingPath) {
    return arrayItem;
  }
  return getNestedValue(arrayItem, remainingPath);
}

// Parse a layer name to detect array patterns
// E.g., "services.title" -> {arrayPath: "services", remainingPath: "title"}
// E.g., "user.name" -> {arrayPath: null, remainingPath: "user.name"}
function parseLayerName(layerName: string, jsonData: any): {arrayPath: string | null, remainingPath: string} {
  const parts = layerName.split('.');
  
  // Check each possible prefix to see if it points to an array
  for (let i = parts.length - 1; i >= 0; i--) {
    const potentialArrayPath = parts.slice(0, i + 1).join('.');
    const remainingPath = parts.slice(i + 1).join('.');
    
    if (isArrayPath(jsonData, potentialArrayPath)) {
      return {
        arrayPath: potentialArrayPath,
        remainingPath: remainingPath
      };
    }
  }
  
  // Not an array path, treat as regular nested object
  return {
    arrayPath: null,
    remainingPath: layerName
  };
}

// Handle messages from the UI
figma.ui.onmessage = async (msg) => {
  if (msg.type === 'populate-data') {
    try {
      const jsonData = msg.data;
      const selection = figma.currentPage.selection;
      
      // Check if something is selected
      if (selection.length === 0) {
        figma.ui.postMessage({
          type: 'error',
          message: 'Please select a frame or element first.'
        });
        return;
      }
      
      let totalUpdated = 0;
      let totalSkipped = 0;
      const skippedLayers: string[] = [];
      
      // Process each selected node
      for (const node of selection) {
        const textNodes = findTextNodes(node);
        
        // Group text nodes by their names (preserving tree order)
        const groupedNodes = groupTextNodesByName(textNodes);
        
        // Load fonts for all text nodes first
        for (const textNode of textNodes) {
          await figma.loadFontAsync(textNode.fontName as FontName);
        }
        
        // Process each group of text nodes with the same name
        for (const [layerName, nodesWithSameName] of groupedNodes) {
          const parsed = parseLayerName(layerName, jsonData);
          
          if (parsed.arrayPath) {
            // This is an array pattern (e.g., "services" or "services.title")
            const array = getArray(jsonData, parsed.arrayPath);
            
            if (array && array.length > 0) {
              // Map each text node to corresponding array item
              for (let i = 0; i < nodesWithSameName.length; i++) {
                if (i < array.length) {
                  const arrayItem = array[i];
                  const value = getValueFromArrayItem(arrayItem, parsed.remainingPath);
                  
                  if (value !== undefined) {
                    let textValue = '';
                    if (typeof value === 'object') {
                      textValue = JSON.stringify(value, null, 2);
                    } else {
                      textValue = String(value);
                    }
                    
                    nodesWithSameName[i].characters = textValue;
                    totalUpdated++;
                  } else {
                    totalSkipped++;
                    skippedLayers.push(`${layerName} [${i}] - field not found in array item`);
                  }
                } else {
                  // More text nodes than array items
                  totalSkipped++;
                  skippedLayers.push(`${layerName} [${i}] - array only has ${array.length} item(s)`);
                }
              }
            } else {
              // Array not found or empty
              totalSkipped += nodesWithSameName.length;
              skippedLayers.push(`${layerName} - array not found or empty`);
            }
          } else {
            // Regular single-value mapping (existing behavior)
            const value = getNestedValue(jsonData, parsed.remainingPath);
            
            if (value !== undefined && !Array.isArray(value)) {
              // Apply the same value to all nodes with this name
              for (const textNode of nodesWithSameName) {
                let textValue = '';
                if (typeof value === 'object') {
                  textValue = JSON.stringify(value, null, 2);
                } else {
                  textValue = String(value);
                }
                
                textNode.characters = textValue;
                totalUpdated++;
              }
            } else if (Array.isArray(value)) {
              // Found an array but layer name doesn't specify which field to use
              totalSkipped += nodesWithSameName.length;
              skippedLayers.push(`${layerName} - points to an array (use ${layerName}[field] or repeat layers)`);
            } else {
              totalSkipped += nodesWithSameName.length;
              skippedLayers.push(`${layerName} - field not found`);
            }
          }
        }
      }
      
      // Send success message with stats
      let message = `Successfully updated ${totalUpdated} text layer(s).`;
      if (totalSkipped > 0) {
        message += ` Skipped ${totalSkipped} layer(s).`;
      }
      
      figma.ui.postMessage({
        type: 'success',
        message: message,
        skippedLayers: skippedLayers.length > 0 ? skippedLayers : null
      });
      
    } catch (error: any) {
      figma.ui.postMessage({
        type: 'error',
        message: `Error: ${error.message}`
      });
    }
  }
  
  if (msg.type === 'cancel') {
    figma.closePlugin();
  }
};