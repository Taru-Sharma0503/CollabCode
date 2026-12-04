const Workspace = require('../../models/Workspace');
const Membership = require('../../models/Membership');
const Invitation = require('../../models/Invitation');
const File = require('../../models/File');
const User = require('../../models/User');
const { ROLES, TEMPLATES, FILE_TYPES, ERROR_CODES } = require('../../../../shared/contracts/constants');
const { AppError } = require('../../middleware/errorHandler');
const Revision = require('../../models/Revision');
const Comment = require('../../models/Comment');
const Message = require('../../models/Message');
const Execution = require('../../models/Execution');
const DocumentSnapshot = require('../../models/DocumentSnapshot');

// Roles that can be granted through invitations / role updates.
// Ownership is never granted this way (there is exactly one owner per workspace).
const ASSIGNABLE_ROLES = [ROLES.MEMBER, ROLES.ADMIN];

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function formatInvitation(invitation, workspace, inviter) {
  return {
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    expiresAt: invitation.expiresAt,
    createdAt: invitation.createdAt,
    workspace: workspace
      ? { id: workspace.id, name: workspace.name, description: workspace.description }
      : null,
    invitedBy: inviter ? { id: inviter.id, name: inviter.name, email: inviter.email } : null
  };
}

function parsePagination(page, limit, defaultLimit = 20) {
  const take = Math.min(100, Math.max(1, parseInt(limit, 10) || defaultLimit));
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  return { pageNum, take, skip: (pageNum - 1) * take };
}

class WorkspacesService {
  async createWorkspace(userId, { name, description = '', template = TEMPLATES.JAVASCRIPT }) {
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      throw new AppError('Workspace name is required.', 422, ERROR_CODES.VALIDATION_ERROR);
    }

    const workspace = await Workspace.create({
      name: name.trim(),
      description: (description || '').trim(),
      ownerId: userId,
      version: 1
    });

    // Create owner membership
    await Membership.create({
      workspaceId: workspace._id,
      userId,
      role: ROLES.OWNER
    });

    // Generate starter files according to template
    await this.generateStarterFiles(workspace._id, template);

    return {
      id: workspace.id,
      name: workspace.name,
      description: workspace.description,
      ownerId: workspace.ownerId.toString(),
      role: ROLES.OWNER,
      memberCount: 1,
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt
    };
  }

  async generateStarterFiles(workspaceId, template) {
    if (template === TEMPLATES.HTML_CSS_JS) {
      const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>CollabCode Web App</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <div class="container">
    <h1>Hello from CollabCode!</h1>
    <p>Real-time collaborative editing in action.</p>
    <button id="counterBtn">Clicks: 0</button>
  </div>
  <script src="script.js"></script>
</body>
</html>`;

      const cssContent = `body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  background: #101827;
  color: #F1F5F9;
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 100vh;
  margin: 0;
}

.container {
  text-align: center;
  padding: 2rem;
  background: #182438;
  border-radius: 10px;
  border: 1px solid #334155;
}

button {
  background: #6C8CFF;
  color: white;
  border: none;
  padding: 0.75rem 1.5rem;
  border-radius: 8px;
  cursor: pointer;
  font-size: 1rem;
}`;

      const jsContent = `let count = 0;
const btn = document.getElementById('counterBtn');

btn.addEventListener('click', () => {
  count++;
  btn.textContent = \`Clicks: \${count}\`;
});

console.log('App initialized successfully!');`;

      await File.create([
        { workspaceId, name: 'index.html', type: FILE_TYPES.FILE, language: 'html', content: htmlContent, size: Buffer.byteLength(htmlContent) },
        { workspaceId, name: 'styles.css', type: FILE_TYPES.FILE, language: 'css', content: cssContent, size: Buffer.byteLength(cssContent) },
        { workspaceId, name: 'script.js', type: FILE_TYPES.FILE, language: 'javascript', content: jsContent, size: Buffer.byteLength(jsContent) }
      ]);
    } else if (template === TEMPLATES.JAVASCRIPT) {
      const jsContent = `// CollabCode JavaScript Workspace
function greet(name) {
  return \`Welcome to CollabCode, \${name}! Ready to build together.\`;
}

console.log(greet('Developer'));

// Calculate Fibonacci sequence
function fibonacci(n) {
  if (n <= 1) return n;
  return fibonacci(n - 1) + fibonacci(n - 2);
}

console.log('Fibonacci(10):', fibonacci(10));`;

      const pkgContent = `{
  "name": "collabcode-project",
  "version": "1.0.0",
  "description": "Collaborative project powered by CollabCode",
  "main": "index.js",
  "scripts": {
    "start": "node index.js"
  }
}`;

      const readmeContent = `# CollabCode Project
Welcome to your real-time collaborative workspace.
- Edit code together with your team
- Live cursors, document synchronization and chat
- Create revisions and restore at any checkpoint
`;

      await File.create([
        { workspaceId, name: 'index.js', type: FILE_TYPES.FILE, language: 'javascript', content: jsContent, size: Buffer.byteLength(jsContent) },
        { workspaceId, name: 'package.json', type: FILE_TYPES.FILE, language: 'json', content: pkgContent, size: Buffer.byteLength(pkgContent) },
        { workspaceId, name: 'README.md', type: FILE_TYPES.FILE, language: 'markdown', content: readmeContent, size: Buffer.byteLength(readmeContent) }
      ]);
    } else {
      // Blank template
      const jsContent = `// Blank workspace starter
console.log('Hello, CollabCode!');
`;
      await File.create([
        { workspaceId, name: 'main.js', type: FILE_TYPES.FILE, language: 'javascript', content: jsContent, size: Buffer.byteLength(jsContent) }
      ]);
    }
  }

  async listWorkspaces(userId, { page = 1, limit = 20 }) {
    const { pageNum, take, skip } = parsePagination(page, limit);

    const memberships = await Membership.find({ userId });
    const workspaceIds = memberships.map((m) => m.workspaceId);

    const total = await Workspace.countDocuments({ _id: { $in: workspaceIds } });
    const workspaces = await Workspace.find({ _id: { $in: workspaceIds } })
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(take);

    // Compute member counts and roles
    const memberCounts = await Membership.aggregate([
      { $match: { workspaceId: { $in: workspaceIds } } },
      { $group: { _id: '$workspaceId', count: { $sum: 1 } } }
    ]);

    const countMap = new Map();
    memberCounts.forEach((mc) => countMap.set(mc._id.toString(), mc.count));

    const roleMap = new Map();
    memberships.forEach((m) => roleMap.set(m.workspaceId.toString(), m.role));

    const items = workspaces.map((ws) => ({
      id: ws.id,
      name: ws.name,
      description: ws.description,
      ownerId: ws.ownerId.toString(),
      role: roleMap.get(ws.id) || ROLES.MEMBER,
      memberCount: countMap.get(ws.id) || 1,
      createdAt: ws.createdAt,
      updatedAt: ws.updatedAt
    }));

    return {
      items,
      pagination: {
        page: pageNum,
        limit: take,
        total,
        totalPages: Math.ceil(total / take)
      }
    };
  }

  async getWorkspace(workspaceId, userId) {
    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      throw new AppError('Workspace not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    const membership = await Membership.findOne({ workspaceId, userId });
    if (!membership) {
      throw new AppError('You do not have access to this workspace.', 403, ERROR_CODES.UNAUTHORIZED);
    }

    const memberCount = await Membership.countDocuments({ workspaceId });

    return {
      id: workspace.id,
      name: workspace.name,
      description: workspace.description,
      ownerId: workspace.ownerId.toString(),
      role: membership.role,
      memberCount,
      version: workspace.version,
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt
    };
  }

  async updateWorkspace(workspaceId, { name, description }) {
    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      throw new AppError('Workspace not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length === 0) {
        throw new AppError('Workspace name cannot be empty.', 422, ERROR_CODES.VALIDATION_ERROR);
      }
      workspace.name = name.trim();
    }

    if (description !== undefined) {
      workspace.description = typeof description === 'string' ? description.trim() : '';
    }

    await workspace.save();

    const memberCount = await Membership.countDocuments({ workspaceId });

    return {
      id: workspace.id,
      name: workspace.name,
      description: workspace.description,
      ownerId: workspace.ownerId.toString(),
      memberCount,
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt
    };
  }

  async deleteWorkspace(workspaceId) {
    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      throw new AppError('Workspace not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    // Cascade delete all associated collections
    await Promise.all([
      Workspace.deleteOne({ _id: workspaceId }),
      Membership.deleteMany({ workspaceId }),
      Invitation.deleteMany({ workspaceId }),
      File.deleteMany({ workspaceId }),
      Revision.deleteMany({ workspaceId }),
      Comment.deleteMany({ workspaceId }),
      Message.deleteMany({ workspaceId }),
      Execution.deleteMany({ workspaceId }),
      DocumentSnapshot.deleteMany({ workspaceId })
    ]);

    return true;
  }

  async getMembers(workspaceId) {
    const memberships = await Membership.find({ workspaceId }).sort({ createdAt: 1 });
    const userIds = memberships.map((m) => m.userId);
    const users = await User.find({ _id: { $in: userIds } });

    const userMap = new Map();
    users.forEach((u) => userMap.set(u.id, u.toSafeObject()));

    return memberships.map((m) => ({
      id: m.id,
      userId: m.userId.toString(),
      user: userMap.get(m.userId.toString()) || null,
      role: m.role,
      joinedAt: m.createdAt
    }));
  }

  async inviteMember(workspaceId, inviterUserId, { email, role = ROLES.MEMBER }, inviterRole = ROLES.MEMBER) {
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new AppError('Valid email address is required.', 422, ERROR_CODES.VALIDATION_ERROR);
    }

    if (!ASSIGNABLE_ROLES.includes(role)) {
      throw new AppError(`Role must be one of: ${ASSIGNABLE_ROLES.join(', ')}.`, 422, ERROR_CODES.VALIDATION_ERROR);
    }

    if (role === ROLES.ADMIN && inviterRole !== ROLES.OWNER) {
      throw new AppError('Only the workspace owner can invite admins.', 403, ERROR_CODES.UNAUTHORIZED);
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Check if user is already a member
    const inviteeUser = await User.findOne({ email: normalizedEmail });
    if (inviteeUser) {
      const alreadyMember = await Membership.findOne({ workspaceId, userId: inviteeUser._id });
      if (alreadyMember) {
        throw new AppError('This user is already a member of the workspace.', 409, ERROR_CODES.CONFLICT);
      }
    }

    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

    // Re-inviting the same person refreshes the existing pending invitation instead of
    // stacking duplicate pop-ups on their side.
    let invitation = await Invitation.findOne({ workspaceId, email: normalizedEmail, status: 'pending' });
    if (invitation) {
      invitation.role = role;
      invitation.invitedBy = inviterUserId;
      invitation.expiresAt = expiresAt;
      await invitation.save();
    } else {
      invitation = await Invitation.create({
        workspaceId,
        email: normalizedEmail,
        role,
        invitedBy: inviterUserId,
        expiresAt,
        status: 'pending'
      });
    }

    const [workspace, inviter] = await Promise.all([
      Workspace.findById(workspaceId),
      User.findById(inviterUserId)
    ]);

    return {
      invitation: formatInvitation(invitation, workspace, inviter),
      inviteeUserId: inviteeUser ? inviteeUser.id : null
    };
  }

  async listPendingInvitations(userId) {
    const user = await User.findById(userId);
    if (!user) {
      throw new AppError('User not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    const invitations = await Invitation.find({
      email: user.email.toLowerCase(),
      status: 'pending',
      expiresAt: { $gt: new Date() }
    })
      .sort({ createdAt: -1 })
      .populate('workspaceId', 'name description')
      .populate('invitedBy', 'name email');

    return invitations
      // Skip invitations whose workspace has since been deleted.
      .filter((inv) => inv.workspaceId)
      .map((inv) => formatInvitation(inv, inv.workspaceId, inv.invitedBy));
  }

  async #findInvitationForUser(invitationId, userId) {
    const [invitation, user] = await Promise.all([
      Invitation.findById(invitationId),
      User.findById(userId)
    ]);

    // Only the person the invitation was addressed to may act on it. Reply with 404
    // (not 403) so other users can't probe which invitation ids exist.
    if (
      !invitation ||
      !user ||
      invitation.email !== user.email.toLowerCase() ||
      invitation.status !== 'pending' ||
      invitation.expiresAt <= new Date()
    ) {
      throw new AppError('Invitation not found or no longer valid.', 404, ERROR_CODES.NOT_FOUND);
    }

    return { invitation, user };
  }

  async acceptInvitation(invitationId, userId) {
    const { invitation, user } = await this.#findInvitationForUser(invitationId, userId);

    const workspace = await Workspace.findById(invitation.workspaceId);
    if (!workspace) {
      throw new AppError('Workspace no longer exists.', 404, ERROR_CODES.NOT_FOUND);
    }

    // Add membership. Never change the role of an existing member here — otherwise
    // an owner/admin accepting a member-level invite would demote themselves.
    const existingMembership = await Membership.findOne({ workspaceId: invitation.workspaceId, userId });
    if (!existingMembership) {
      await Membership.create({ workspaceId: invitation.workspaceId, userId, role: invitation.role });
    }

    invitation.status = 'accepted';
    await invitation.save();

    return {
      workspace: {
        id: workspace.id,
        name: workspace.name,
        description: workspace.description
      },
      invitation: { id: invitation.id, status: invitation.status },
      inviterUserId: invitation.invitedBy.toString(),
      user: { id: user.id, name: user.name, email: user.email }
    };
  }

  async declineInvitation(invitationId, userId) {
    const { invitation, user } = await this.#findInvitationForUser(invitationId, userId);

    invitation.status = 'declined';
    await invitation.save();

    return {
      invitation: { id: invitation.id, status: invitation.status },
      workspaceId: invitation.workspaceId.toString(),
      inviterUserId: invitation.invitedBy.toString(),
      user: { id: user.id, name: user.name, email: user.email }
    };
  }

  async updateMemberRole(workspaceId, targetUserId, newRole, requesterId, requesterRole = ROLES.MEMBER) {
    if (!ASSIGNABLE_ROLES.includes(newRole)) {
      throw new AppError(`Role must be one of: ${ASSIGNABLE_ROLES.join(', ')}.`, 422, ERROR_CODES.VALIDATION_ERROR);
    }

    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      throw new AppError('Workspace not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    if (workspace.ownerId.toString() === targetUserId) {
      throw new AppError('Cannot change the role of the workspace owner.', 400, ERROR_CODES.VALIDATION_ERROR);
    }

    const member = await Membership.findOne({ workspaceId, userId: targetUserId });
    if (!member) {
      throw new AppError('Member not found in this workspace.', 404, ERROR_CODES.NOT_FOUND);
    }

    // Only the owner may grant admin or change another admin's role
    if (requesterRole !== ROLES.OWNER && (newRole === ROLES.ADMIN || member.role !== ROLES.MEMBER)) {
      throw new AppError('Only the workspace owner can manage admin roles.', 403, ERROR_CODES.UNAUTHORIZED);
    }

    member.role = newRole;
    await member.save();

    return {
      id: member.id,
      userId: member.userId.toString(),
      role: member.role
    };
  }

  async removeMember(workspaceId, targetUserId, requesterId, requesterRole = ROLES.MEMBER) {
    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      throw new AppError('Workspace not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    if (workspace.ownerId.toString() === targetUserId) {
      throw new AppError('Cannot remove the workspace owner.', 400, ERROR_CODES.VALIDATION_ERROR);
    }

    const target = await Membership.findOne({ workspaceId, userId: targetUserId });
    if (!target) {
      throw new AppError('Member not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    // Admins may remove members (or themselves), but only the owner may remove another admin
    if (target.role === ROLES.ADMIN && requesterRole !== ROLES.OWNER && targetUserId !== requesterId) {
      throw new AppError('Only the workspace owner can remove admins.', 403, ERROR_CODES.UNAUTHORIZED);
    }

    await Membership.deleteOne({ _id: target._id });

    return true;
  }

  /** Lets a member or admin leave a workspace on their own. The owner cannot leave. */
  async leaveWorkspace(workspaceId, userId) {
    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      throw new AppError('Workspace not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    if (workspace.ownerId.toString() === userId.toString()) {
      throw new AppError(
        'The owner cannot leave their own workspace. Delete the workspace instead.',
        400,
        ERROR_CODES.VALIDATION_ERROR
      );
    }

    const result = await Membership.deleteOne({ workspaceId, userId });
    if (result.deletedCount === 0) {
      throw new AppError('You are not a member of this workspace.', 404, ERROR_CODES.NOT_FOUND);
    }

    return true;
  }
}

module.exports = new WorkspacesService();
