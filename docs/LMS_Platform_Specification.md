# Build A Complete Multi-Institution Lms + Live Classroom + Ai Voice Translation Platform

## Table of Contents

- [Module 1: Multi-Tenant Saas Architecture](#module-1-multi-tenant-saas-architecture)
- [Module 2: User Authentication And Management](#module-2-user-authentication-and-management)
- [Module 3: Dynamic Role And Permission Management](#module-3-dynamic-role-and-permission-management)
- [Module 4: Complete Academic Management System](#module-4-complete-academic-management-system)
- [Module 5: Udemy-Style Course Marketplace](#module-5-udemy-style-course-marketplace)
- [Module 6: Zoom-Style Live Virtual Classroom](#module-6-zoom-style-live-virtual-classroom)
- [Module 7: Ai Real-Time Voice Translation](#module-7-ai-real-time-voice-translation)
- [Module 8: Examination And Assessment System](#module-8-examination-and-assessment-system)
- [Module 9: Certificates And Learning Paths](#module-9-certificates-and-learning-paths)
- [Module 10: Student Management](#module-10-student-management)
- [Module 11: Teacher And Staff Management](#module-11-teacher-and-staff-management)
- [Module 12: Parent / Guardian Portal](#module-12-parent--guardian-portal)
- [Module 13: Fees, Payments And Billing](#module-13-fees-payments-and-billing)
- [Module 14: Communication And Notifications](#module-14-communication-and-notifications)
- [Module 15: Analytics And Reporting](#module-15-analytics-and-reporting)
- [Module 16: Super Admin Control Panel](#module-16-super-admin-control-panel)
- [Module 17: Institution Admin Dashboard](#module-17-institution-admin-dashboard)
- [Module 18: Design And User Experience](#module-18-design-and-user-experience)
- [Module 19: Technical Architecture](#module-19-technical-architecture)
- [Module 20: Database Design](#module-20-database-design)
- [Module 21: Security And Compliance](#module-21-security-and-compliance)
- [Module 22: Mobile Application Readiness](#module-22-mobile-application-readiness)
- [Module 23: Development Execution Plan](#module-23-development-execution-plan)
- [Important development instructions](#important-development-instructions)
- [Final deliverable](#final-deliverable)

## Project Overview

Act as a Senior SaaS Software Architect, Product Manager, UI/UX Designer, Database Architect, and Full-Stack Development Engineer.

### Your task is to design and develop a complete, scalable, production-ready, multi-tenant Learning Management System (LMS) that combines the functionality of

| Reference | Functionality |
| --- | --- |
| Udemy | Online course marketplace and self-paced learning. |
| Zoom | Real-time virtual classrooms and video conferencing. |
| AI-powered real-time voice translation | Multilingual live lectures with translated audio. |
| Moodle / Canvas | Complete academic and institutional LMS. |
| Enterprise SaaS | Multi-institution management, subscriptions, roles, permissions, and billing. |

Do not build just a demo, landing page, or static dashboard. Build a fully functional application with working modules, database relationships, APIs, permissions, and responsive interfaces.

---

## Module 1: Multi-Tenant Saas Architecture

The platform must support multiple independent institutions.

### Examples

- Universities
- Colleges
- Schools
- Coaching institutes
- Corporate training organizations
- Online academies
- Individual instructors

Each institution must have its own isolated environment.

### Every institution must independently configure

- User roles
- Permissions
- Departments
- Faculties
- Courses
- Academic sessions
- Classes
- Batches
- Teachers
- Students
- Exams
- Certificates
- Branding
- Payment settings
- Language settings
- Notification settings
- Enabled modules

### Important architecture requirements

- Implement tenant-based data isolation.
- Every institution-owned database record must have an institution_id or equivalent tenant reference.
- Prevent cross-institution data access.
- Support institution-specific subdomains and custom domains.
- Support institution-specific branding and logos.
- Support configurable modules per institution.
- Support configurable permissions per institution.
- Support global SaaS administration.

### Platform Structure

```text
SUPER ADMIN
├── Institution A
│   ├── Administrators
│   ├── Teachers
│   ├── Students
│   └── Courses
├── Institution B
│   ├── Administrators
│   ├── Teachers
│   ├── Students
│   └── Courses
└── Institution C
```

One institution must never be able to access another institution's private information.

---

## Module 2: User Authentication And Management

### Implement

- Sign up
- Sign in
- Email verification
- Phone verification
- Forgot password
- Password reset
- Two-factor authentication
- Social login
- Session management
- Device management
- Invitation-based registration
- Bulk user import
- CSV/Excel import
- Account suspension
- Account activation
- User profile management

### Support different registration flows

- Individual student registration.
- Teacher registration.
- Institution registration.
- Institution invitation.
- Super administrator account creation.

---

## Module 3: Dynamic Role And Permission Management

This is a critical requirement.

Every institution must have its own role and permission configuration.

Do not hardcode roles globally.

Implement dynamic RBAC (Role-Based Access Control).

### Default platform roles

- Platform Super Admin
- Platform Support Admin
- Institution Owner
- Institution Admin
- Principal / Director
- Department Head
- Teacher / Instructor
- Assistant Teacher
- Student
- Parent / Guardian
- Accountant
- Examination Officer
- HR Manager
- Content Manager
- Support Agent

### Each institution can

- Create unlimited custom roles.
- Rename existing roles.
- Delete custom roles.
- Duplicate roles.
- Assign permissions.
- Create permission groups.
- Assign users to multiple roles.
- Set role hierarchy.
- Configure department-level access.
- Configure course-level access.
- Configure class-level access.
- Configure student-level access.

### Permission Examples

| Resource | Permissions |
| --- | --- |
| Users | `users.view`, `users.create`, `users.edit`, `users.delete`, `users.export` |
| Courses | `courses.view`, `courses.create`, `courses.edit`, `courses.delete`, `courses.publish` |
| Live Classroom | `classroom.create`, `classroom.start`, `classroom.join`, `classroom.record`, `classroom.moderate` |
| Examinations | `exams.create`, `exams.publish`, `exams.grade`, `exams.results.view` |
| Billing | `billing.view`, `billing.manage`, `billing.refund` |

Build a visual permission matrix where institution administrators can toggle permissions.

Enforce permissions on BOTH backend APIs and frontend interfaces.

Also implement resource-level authorization so teachers only access assigned courses, classes, and students.

---

## Module 4: Complete Academic Management System

Build a complete institutional academic management module.

### Features

- Academic year management
- Semester management
- Session management
- Department management
- Faculty management
- Course management
- Subject management
- Class management
- Batch management
- Section management
- Timetable management
- Student enrollment
- Teacher assignment
- Class assignment
- Academic calendar
- Holiday management
- Academic progression
- Student transfers
- Student promotion
- Graduation management

Allow institutions to customize their academic structures.

---

## Module 5: Udemy-Style Course Marketplace

Build a complete online learning marketplace.

### Course creation

- Course title
- Description
- Thumbnail
- Promotional video
- Category
- Subcategory
- Skill level
- Language
- Course duration
- Pricing
- Instructor
- Learning objectives
- Prerequisites
- Course tags

### Course content

- Sections
- Chapters
- Video lessons
- Audio lessons
- PDF documents
- Presentations
- Downloadable resources
- Text lessons
- Embedded content
- External learning resources

### Learning features

- Video player
- Playback speed
- Resume from last position
- Lesson completion tracking
- Course bookmarks
- Notes
- Highlights
- Discussion sections
- Course reviews
- Ratings
- Q&A
- Learning progress
- Course completion percentage

### Advanced features

- Drip content
- Prerequisite lessons
- Learning paths
- Course bundles
- Course subscriptions
- Free and paid courses
- Course coupons
- Course promotions
- Instructor revenue sharing
- Affiliate system

### Course publishing workflow

`Draft → Review → Approved → Published → Archived`

Support both institution-private courses and publicly available marketplace courses.

---

## Module 6: Zoom-Style Live Virtual Classroom

Build a complete real-time classroom system.

### Video conferencing

- One-to-one video calls
- Group video meetings
- Teacher-led classes
- Webinars
- Large virtual classrooms
- Audio-only meetings
- Screen sharing
- Whiteboard
- Chat
- Private messaging
- Reactions
- Hand raising
- Polls
- Q&A
- Waiting room
- Participant management
- Host controls
- Co-host controls
- Breakout rooms
- Meeting passwords
- Mute/unmute
- Camera controls
- Participant permissions
- Background effects

### Class management

- Schedule live classes
- Recurring meetings
- Meeting invitations
- Calendar integration
- Meeting reminders
- Attendance tracking
- Late joining
- Early leaving
- Session duration
- Class recordings
- Recording playback
- Meeting reports

### Teacher controls

- Start/end class
- Mute all participants
- Remove participant
- Disable participant microphone
- Disable participant camera
- Share screen
- Share documents
- Create polls
- Assign breakout rooms
- Control student participation

Students should be able to join from desktop, mobile, and browser without complicated installation.

Use a suitable real-time communication architecture such as WebRTC with an SFU-based media server or a reliable managed video infrastructure.

Do not simulate video calling with static UI.

---

## Module 7: Ai Real-Time Voice Translation

This is one of the platform's most important differentiating features.

Build a multilingual live lecture translation system.

### Example

A teacher speaks English.

### Students can select

- Hindi
- Punjabi
- Spanish
- French
- Arabic
- German
- Chinese
- Japanese
- Other supported languages.

### The system should

- Capture the teacher's live audio.
- Process audio using streaming speech recognition.
- Detect the spoken language.
- Generate translated speech or text.
- Stream translated audio to students.
- Display translated subtitles.
- Minimize translation latency.
- Preserve synchronization with the original lecture.

### Student experience

Every student independently selects their preferred language.

### Example

Teacher speaks English.

| Student | Audio language |
| --- | --- |
| A | Hindi |
| B | Punjabi |
| C | Spanish |
| D | English (original audio) |

### Each student must be able to independently configure

- Original audio
- Translated audio
- Subtitles
- Subtitle language
- Translation voice
- Translation speed
- Audio volume

### Teacher experience

- Enable/disable AI translation.
- Select source language.
- Select translation languages.
- Choose original or translated audio distribution.
- View translation status.
- View supported languages.
- Configure translation settings.

### Translation Architecture

```mermaid
flowchart TD
    N0["Live microphone audio"]
    N1["Streaming audio processing"]
    N2["Speech recognition / transcription"]
    N3["Language detection"]
    N4["Translation engine"]
    N5["Text-to-speech generation"]
    N6["Audio streaming to individual students"]
    N0 --> N1 --> N2 --> N3 --> N4 --> N5 --> N6
```

Use streaming APIs and asynchronous processing.

Evaluate appropriate speech-to-text, translation, and text-to-speech providers.

Design provider-independent interfaces so services can be changed later.

### Implement

- Streaming translation
- Partial transcription
- Sentence-level translation
- Translation caching where appropriate
- Per-student language routing
- Translation usage tracking
- Cost monitoring
- Fallback handling
- Reconnection handling

Never claim that translation is real-time unless the streaming pipeline actually works.

---

## Module 8: Examination And Assessment System

Build a comprehensive examination engine.

### Question types

- Multiple choice
- Multiple select
- True/False
- Fill in the blanks
- Short answer
- Long answer
- Essay
- Matching
- Ordering
- File upload
- Audio response
- Video response
- Coding questions

### Features

- Question bank
- Question categories
- Random questions
- Randomized options
- Timed exams
- Scheduled exams
- Practice tests
- Mock tests
- Negative marking
- Auto grading
- Manual grading
- Rubrics
- Exam instructions
- Attempt limits
- Result publishing
- Grade management
- Leaderboards
- Exam analytics

### Support assignments

- Assignment creation
- File submissions
- Submission deadlines
- Late submissions
- Teacher feedback
- Grading
- Resubmissions

---

## Module 9: Certificates And Learning Paths

### Implement

- Course completion certificates
- Institutional certificates
- Professional certificates
- Custom certificate templates
- QR verification
- Unique certificate IDs
- PDF generation
- Certificate validation portal

### Learning paths

- Sequential courses
- Skill-based learning paths
- Prerequisite courses
- Learning milestones
- Progress tracking
- Completion requirements

---

## Module 10: Student Management

### Implement

- Student profiles
- Admission management
- Enrollment
- Student ID generation
- Student documents
- Guardian information
- Class allocation
- Batch allocation
- Attendance
- Academic history
- Grades
- Learning progress
- Certificates
- Fee status
- Student communication
- Student performance analytics

---

## Module 11: Teacher And Staff Management

### Implement

- Teacher profiles
- Teacher onboarding
- Qualifications
- Departments
- Assigned courses
- Assigned classes
- Timetables
- Live teaching sessions
- Attendance
- Teaching analytics
- Performance reports
- Payroll integration readiness
- Staff leave management

---

## Module 12: Parent / Guardian Portal

### Parents should be able to

- View student progress
- View attendance
- View examination results
- View assignments
- View fee status
- Receive notifications
- Communicate with teachers
- Download reports
- View certificates

A parent must only see students explicitly linked to their account.

---

## Module 13: Fees, Payments And Billing

### Institution-level financial management

- Fee structures
- Admission fees
- Course fees
- Tuition fees
- Installments
- Invoices
- Receipts
- Discounts
- Scholarships
- Refunds
- Outstanding balances
- Payment reminders
- Financial reports

### SaaS platform billing

- Free plan
- Starter plan
- Professional plan
- Enterprise plan
- Monthly subscriptions
- Annual subscriptions
- Usage-based billing
- Institution limits
- Student limits
- Teacher limits
- Storage limits
- Live classroom usage
- AI translation minutes
- Payment history
- Subscription upgrades
- Subscription cancellation

Support configurable payment gateway integrations.

Keep institutional payments and SaaS subscription payments logically separate.

---

## Module 14: Communication And Notifications

### Implement

- Internal messaging
- Teacher-student messaging
- Group conversations
- Announcements
- Email notifications
- SMS integration
- Push notifications
- WhatsApp integration readiness
- Course notifications
- Exam reminders
- Assignment reminders
- Fee reminders
- Live class reminders
- Attendance alerts

Provide institution-level notification configuration.

---

## Module 15: Analytics And Reporting

| Scope | Metrics |
| --- | --- |
| Super Admin analytics | Total institutions; Active institutions; Total students; Total teachers; Total courses; Monthly recurring revenue; Subscription analytics; Platform usage; Translation minutes; Live classroom usage; Storage consumption |
| Institution analytics | Student enrollment; Course performance; Teacher performance; Attendance; Examination results; Revenue; Fees collection; Course completion; Student engagement |
| Teacher analytics | Assigned students; Course progress; Attendance; Assignment completion; Exam performance |
| Student analytics | Learning hours; Course progress; Grades; Certificates; Attendance; Learning achievements |

Include exportable reports in PDF and Excel formats.

---

## Module 16: Super Admin Control Panel

Build a separate platform administration dashboard.

### Features

- Institution management
- Institution approvals
- Subscription management
- SaaS plans
- Payment management
- Platform-wide users
- Platform analytics
- Global feature flags
- Global language settings
- AI provider settings
- Video provider settings
- Storage configuration
- Email configuration
- API integrations
- System monitoring
- Audit logs
- Support tickets
- Platform announcements

Super Admin can enable or disable modules for individual institutions.

---

## Module 17: Institution Admin Dashboard

Every institution should receive its own administrative dashboard.

### Dashboard modules

- Overview
- Students
- Teachers
- Staff
- Departments
- Courses
- Classes
- Batches
- Live classrooms
- Exams
- Assignments
- Attendance
- Certificates
- Fees
- Reports
- Settings
- Roles and permissions
- Branding
- Integrations

Institution administrators should only manage their own institution.

---

## Module 18: Design And User Experience

Create a premium, modern SaaS interface.

### Design references

- Linear
- Notion
- Stripe
- Udemy
- Zoom
- Modern university portals

### Design requirements

- Clean and professional UI.
- Responsive desktop layout.
- Responsive tablet layout.
- Mobile-first student experience.
- Collapsible sidebar.
- Global search.
- Breadcrumb navigation.
- Reusable components.
- Data tables.
- Filters.
- Pagination.
- Charts.
- Modal dialogs.
- Toast notifications.
- Dark mode.
- Light mode.
- Accessible forms.

### Create different dashboards for

- Super Admin
- Institution Admin
- Teacher
- Student
- Parent
- Accountant

Use consistent design tokens, spacing, typography, colors, and reusable UI components.

---

## Module 19: Technical Architecture

Choose a maintainable production-grade stack.

### Preferred stack, subject to project compatibility

| Layer | Preferred technologies |
| --- | --- |
| Frontend | Next.js; React; TypeScript; Tailwind CSS; Accessible component library |
| Backend | NestJS or structured Next.js backend; REST APIs or GraphQL; WebSocket communication; Background job processing |
| Database | PostgreSQL; Redis; Prisma ORM or equivalent |
| Storage | S3-compatible object storage; CDN; Secure file uploads |
| Realtime | WebRTC; SFU media infrastructure; WebSockets |
| AI | Streaming speech recognition; Translation API; Text-to-speech API |
| Infrastructure | Docker; CI/CD; Environment-based configuration; Monitoring; Error tracking; Automated backups |

### Architecture requirements

- Modular architecture.
- Reusable services.
- Clear separation of concerns.
- API versioning.
- Input validation.
- Database migrations.
- Structured logging.
- Rate limiting.
- Secure authentication.
- Secure file handling.
- Background processing.
- Automated tests.

Do not expose secret API keys in frontend code.

---

## Module 20: Database Design

Design a complete relational database.

### Core entities should include

| # | Database entity |
| --- | --- |
| 1 | `institutions` |
| 2 | `institution_domains` |
| 3 | `institution_settings` |
| 4 | `users` |
| 5 | `user_profiles` |
| 6 | `user_institutions` |
| 7 | `roles` |
| 8 | `permissions` |
| 9 | `role_permissions` |
| 10 | `user_roles` |
| 11 | `departments` |
| 12 | `academic_sessions` |
| 13 | `classes` |
| 14 | `batches` |
| 15 | `subjects` |
| 16 | `courses` |
| 17 | `course_sections` |
| 18 | `lessons` |
| 19 | `lesson_resources` |
| 20 | `enrollments` |
| 21 | `learning_progress` |
| 22 | `live_sessions` |
| 23 | `live_participants` |
| 24 | `attendance` |
| 25 | `translation_sessions` |
| 26 | `translation_preferences` |
| 27 | `translation_usage` |
| 28 | `exams` |
| 29 | `questions` |
| 30 | `question_options` |
| 31 | `exam_attempts` |
| 32 | `exam_answers` |
| 33 | `assignments` |
| 34 | `submissions` |
| 35 | `certificates` |
| 36 | `invoices` |
| 37 | `payments` |
| 38 | `subscriptions` |
| 39 | `subscription_plans` |
| 40 | `notifications` |
| 41 | `messages` |
| 42 | `audit_logs` |

Add the necessary relationships, foreign keys, indexes, constraints, and tenant isolation rules.

Do not create a flat database without proper relationships.

---

## Module 21: Security And Compliance

### Implement

- Tenant isolation
- Role-based authorization
- Resource-level authorization
- Secure password hashing
- Two-factor authentication
- CSRF protection where applicable
- XSS prevention
- SQL injection prevention
- API rate limiting
- Secure file access
- Signed file URLs
- Audit trails
- Session revocation
- Data export
- Data deletion workflows
- Consent management
- Recording consent
- Privacy settings

Design the platform with applicable data protection requirements in mind, including GDPR where relevant.

---

## Module 22: Mobile Application Readiness

### Design APIs and responsive interfaces that support future

- Android application
- iOS application
- Student mobile application
- Teacher mobile application
- Parent mobile application

Ensure live classroom and translation functionality can work on mobile devices.

---

## Module 23: Development Execution Plan

Do not attempt to implement everything in one giant unstructured codebase.

### Follow these phases

### Phase 1: Foundation

- [ ] Project architecture
- [ ] Database design
- [ ] Authentication
- [ ] Multi-tenancy
- [ ] Institution management
- [ ] RBAC
- [ ] Super Admin dashboard

### Phase 2: Core Lms

- [ ] Academic management
- [ ] Students
- [ ] Teachers
- [ ] Courses
- [ ] Lessons
- [ ] Enrollment
- [ ] Learning progress

### Phase 3: Live Classroom

- [ ] Scheduling
- [ ] Video/audio
- [ ] Screen sharing
- [ ] Chat
- [ ] Attendance
- [ ] Recording

### Phase 4: Ai Translation

- [ ] Speech recognition
- [ ] Translation
- [ ] Text-to-speech
- [ ] Student language preferences
- [ ] Live translated audio
- [ ] Subtitles
- [ ] Usage tracking

### Phase 5: Assessments

- [ ] Exams
- [ ] Assignments
- [ ] Grading
- [ ] Results
- [ ] Certificates

### Phase 6: Financial System

- [ ] Fees
- [ ] Payments
- [ ] Invoices
- [ ] SaaS subscriptions
- [ ] Usage billing

### Phase 7: Analytics

- [ ] Reports
- [ ] Dashboards
- [ ] Export
- [ ] Platform analytics

### Phase 8: Production Readiness

- [ ] Security testing
- [ ] Performance testing
- [ ] Tenant isolation testing
- [ ] Integration testing
- [ ] Automated tests
- [ ] Deployment
- [ ] Monitoring

---

## Important Development Instructions

- [ ] First inspect the existing project and identify its current architecture.
- [ ] Do not destroy or unnecessarily replace existing working functionality.
- [ ] Prepare a complete implementation roadmap.
- [ ] Design the database schema before implementing business modules.
- [ ] Implement real backend functionality, not just frontend mockups.
- [ ] Every button, form, table action, and navigation item must have a meaningful working behavior.
- [ ] Never use fake data as a substitute for production integrations.
- [ ] If an external API is unavailable, create a clean provider interface and clearly identify what needs credentials.
- [ ] Implement automated tests for critical functionality.
- [ ] Test institution isolation thoroughly.
- [ ] Test permission enforcement on backend APIs.
- [ ] Keep code modular and maintainable.
- [ ] Document API endpoints and environment variables.
- [ ] Provide database migration and seed scripts.
- [ ] Maintain a development progress checklist.
- [ ] Do not mark a module complete until its core functionality has been implemented and tested.
- [ ] Do not pretend external video, AI, payment, or messaging services are integrated when they are not.
- [ ] Optimize for scalability and long-term maintainability.

---

## Final Deliverable

### Deliver a complete SaaS LMS platform with

- [ ] Multi-institution architecture
- [ ] Institution-specific roles and permissions
- [ ] Super Admin panel
- [ ] Institution Admin panel
- [ ] Teacher dashboard
- [ ] Student dashboard
- [ ] Parent portal
- [ ] Complete course marketplace
- [ ] Live Zoom-style classroom
- [ ] Real-time AI voice translation
- [ ] Examination system
- [ ] Assignment system
- [ ] Certificate system
- [ ] Academic management
- [ ] Fees and payments
- [ ] SaaS subscriptions
- [ ] Analytics and reporting
- [ ] Responsive UI
- [ ] Secure APIs
- [ ] Production-ready database architecture

Start by analyzing the existing repository, then present the architecture, database schema, module roadmap, and implementation priorities. After that, begin implementing Phase 1 and continue systematically.

The objective is to build a real, extensible, multi-institution SaaS education platform, not merely a visual prototype.
