const File = require('../../models/File');
const { FILE_TYPES, ERROR_CODES } = require('../../../../shared/contracts/constants');
const { AppError } = require('../../middleware/errorHandler');
const documentManager = require('../../collaboration/documentManager');
const { isObjectIdString } = require('../../utils/ids');

class FilesService {
  normalizeParentId(parentId) {
    if (!parentId || parentId === 'null' || parentId === 'undefined') {
      return null;
    }
    // Anything else must be a real id: an object like { $ne: null } would match any folder.
    if (!isObjectIdString(parentId)) {
      throw new AppError('parentId must be a folder id or null.', 422, ERROR_CODES.VALIDATION_ERROR);
    }
    return parentId;
  }

  detectLanguage(fileName) {
    const ext = fileName.split('.').pop()?.toLowerCase();
    switch (ext) {
      case 'js':
      case 'jsx':
      case 'mjs':
        return 'javascript';
      case 'ts':
      case 'tsx':
        return 'typescript';
      case 'html':
      case 'htm':
        return 'html';
      case 'css':
        return 'css';
      case 'json':
        return 'json';
      case 'md':
      case 'markdown':
        return 'markdown';
      case 'py':
        return 'python';
      default:
        return 'javascript';
    }
  }

  formatFile(file) {
    return {
      id: file.id,
      workspaceId: file.workspaceId.toString(),
      parentId: file.parentId ? file.parentId.toString() : null,
      name: file.name,
      type: file.type,
      language: file.language,
      size: file.size || 0,
      updatedAt: file.updatedAt,
      createdAt: file.createdAt
    };
  }

  async listFiles(workspaceId) {
    const files = await File.find({ workspaceId }).sort({ type: -1, name: 1 });
    return files.map((f) => this.formatFile(f));
  }

  async getFile(workspaceId, fileId) {
    // Include live collaborative edits that haven't been persisted yet (the web preview reads
    // the page's other files through this).
    if (isObjectIdString(fileId)) await documentManager.flushDoc(workspaceId, fileId);
    const file = await File.findOne({ _id: fileId, workspaceId });
    if (!file) {
      throw new AppError('File not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    const formatted = this.formatFile(file);
    formatted.content = file.content || '';
    return formatted;
  }

  validateName(name) {
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      throw new AppError('File name is required.', 422, ERROR_CODES.VALIDATION_ERROR);
    }
    if (/[\/]/.test(name) || name.trim() === '.' || name.trim() === '..') {
      throw new AppError('File name cannot contain slashes or be "." / "..".', 422, ERROR_CODES.VALIDATION_ERROR);
    }
  }

  async createFile(workspaceId, { name, type = FILE_TYPES.FILE, parentId = null, language, content = '' }) {
    this.validateName(name);
    if (!Object.values(FILE_TYPES).includes(type)) {
      throw new AppError(`Type must be one of: ${Object.values(FILE_TYPES).join(', ')}`, 422, ERROR_CODES.VALIDATION_ERROR);
    }
    if (typeof content !== 'string') {
      content = '';
    }

    const normParentId = this.normalizeParentId(parentId);

    // Validate parent folder if specified
    if (normParentId) {
      const parent = await File.findOne({ _id: normParentId, workspaceId });
      if (!parent) {
        throw new AppError('Parent folder not found.', 404, ERROR_CODES.NOT_FOUND);
      }
      if (parent.type !== FILE_TYPES.FOLDER) {
        throw new AppError('Parent must be a folder.', 422, ERROR_CODES.VALIDATION_ERROR);
      }
    }

    // Check duplicate name in same parent
    const existing = await File.findOne({
      workspaceId,
      parentId: normParentId,
      name: name.trim()
    });

    if (existing) {
      throw new AppError(`An item named "${name.trim()}" already exists in this folder.`, 409, ERROR_CODES.CONFLICT);
    }

    const resolvedLanguage = language || this.detectLanguage(name.trim());
    const size = Buffer.byteLength(content || '', 'utf8');

    const file = await File.create({
      workspaceId,
      parentId: normParentId,
      name: name.trim(),
      type,
      language: type === FILE_TYPES.FOLDER ? undefined : resolvedLanguage,
      size: type === FILE_TYPES.FOLDER ? 0 : size,
      content: type === FILE_TYPES.FOLDER ? '' : (content || '')
    });

    return this.formatFile(file);
  }

  async updateFile(workspaceId, fileId, { name, parentId }) {
    const file = await File.findOne({ _id: fileId, workspaceId });
    if (!file) {
      throw new AppError('File not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    let targetParentId = file.parentId;
    if (parentId !== undefined) {
      targetParentId = this.normalizeParentId(parentId);
      if (targetParentId) {
        // Prevent moving into itself
        if (String(targetParentId) === String(file._id)) {
          throw new AppError('Cannot move folder into itself.', 400, ERROR_CODES.VALIDATION_ERROR);
        }
        const parent = await File.findOne({ _id: targetParentId, workspaceId });
        if (!parent || parent.type !== FILE_TYPES.FOLDER) {
          throw new AppError('Target parent folder not found.', 404, ERROR_CODES.NOT_FOUND);
        }

        // Prevent moving a folder into one of its own descendants (would create a cycle
        // and detach the whole subtree from the root)
        let ancestor = parent;
        while (ancestor && ancestor.parentId) {
          if (String(ancestor.parentId) === String(file._id)) {
            throw new AppError('Cannot move a folder into one of its own subfolders.', 400, ERROR_CODES.VALIDATION_ERROR);
          }
          ancestor = await File.findOne({ _id: ancestor.parentId, workspaceId });
        }
      }
    }

    if (name !== undefined) {
      this.validateName(name);
    }
    const targetName = name !== undefined ? name.trim() : file.name;

    // Check duplicate name
    if (targetName !== file.name || String(targetParentId || '') !== String(file.parentId || '')) {
      const existing = await File.findOne({
        workspaceId,
        parentId: targetParentId,
        name: targetName,
        _id: { $ne: file._id }
      });

      if (existing) {
        throw new AppError(`An item named "${targetName}" already exists in the target location.`, 409, ERROR_CODES.CONFLICT);
      }
    }

    file.name = targetName;
    file.parentId = targetParentId;
    if (file.type === FILE_TYPES.FILE) {
      file.language = this.detectLanguage(targetName);
    }

    await file.save();
    return this.formatFile(file);
  }

  async deleteFile(workspaceId, fileId) {
    const file = await File.findOne({ _id: fileId, workspaceId });
    if (!file) {
      throw new AppError('File not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    if (file.type === FILE_TYPES.FOLDER) {
      // Recursively gather all descendants
      const idsToDelete = [file._id];
      const findChildren = async (pId) => {
        const children = await File.find({ workspaceId, parentId: pId });
        for (const child of children) {
          idsToDelete.push(child._id);
          if (child.type === FILE_TYPES.FOLDER) {
            await findChildren(child._id);
          }
        }
      };

      await findChildren(file._id);
      await File.deleteMany({ _id: { $in: idsToDelete } });
      await documentManager.discardDocs(workspaceId, idsToDelete.map((id) => id.toString()));
      return idsToDelete.map((id) => id.toString());
    }

    await File.deleteOne({ _id: file._id });
    await documentManager.discardDocs(workspaceId, [file._id.toString()]);
    return [file._id.toString()];
  }

  async duplicateFile(workspaceId, fileId, { name }) {
    const file = await File.findOne({ _id: fileId, workspaceId });
    if (!file) {
      throw new AppError('File not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    if (file.type === FILE_TYPES.FOLDER) {
      throw new AppError('Duplicating folders is not supported.', 422, ERROR_CODES.VALIDATION_ERROR);
    }

    let duplicateName;
    if (name !== undefined && name !== null && String(name).trim().length > 0) {
      this.validateName(name);
      duplicateName = name.trim();
    } else {
      // "index.js" -> "index-copy.js" (keeps the extension so language detection still works)
      const dot = file.name.lastIndexOf('.');
      duplicateName = dot > 0
        ? `${file.name.slice(0, dot)}-copy${file.name.slice(dot)}`
        : `${file.name}-copy`;
    }

    // Make sure the copy contains the latest live (not yet persisted) edits
    await documentManager.flushDoc(workspaceId, fileId);
    const latest = await File.findOne({ _id: fileId, workspaceId });
    const content = (latest || file).content || '';

    const existing = await File.findOne({
      workspaceId,
      parentId: file.parentId,
      name: duplicateName
    });

    if (existing) {
      throw new AppError(`An item named "${duplicateName}" already exists.`, 409, ERROR_CODES.CONFLICT);
    }

    const duplicated = await File.create({
      workspaceId,
      parentId: file.parentId,
      name: duplicateName,
      type: file.type,
      language: file.language,
      size: Buffer.byteLength(content, 'utf8'),
      content
    });

    return this.formatFile(duplicated);
  }
}

module.exports = new FilesService();
