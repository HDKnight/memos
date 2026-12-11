package api

import (
	"context"
	"slices"

	"github.com/pkg/errors"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	filterpkg "github.com/usememos/memos/filter"
	"github.com/usememos/memos/store"
)

// maxFilterFolderNames bounds the folder lookups one filter can trigger.
const maxFilterFolderNames = 50

func (s *APIService) validateMemoFilterForUser(ctx context.Context, filterText string, user *store.User) error {
	engine, err := filterpkg.DefaultEngine()
	if err != nil {
		return status.Errorf(codes.Internal, "failed to initialize filter: %v", err)
	}
	return s.validateFilterSpaceAccess(ctx, filterText, engine, user)
}

func (s *APIService) validateAttachmentFilterForUser(ctx context.Context, filterText string, user *store.User) error {
	engine, err := filterpkg.DefaultAttachmentEngine()
	if err != nil {
		return status.Errorf(codes.Internal, "failed to initialize filter: %v", err)
	}
	return s.validateFilterSpaceAccess(ctx, filterText, engine, user)
}

func (s *APIService) validateFilterSpaceAccess(ctx context.Context, filterText string, engine *filterpkg.Engine, user *store.User) error {
	program, err := engine.Compile(ctx, filterText)
	if err != nil {
		return status.Errorf(codes.InvalidArgument, "invalid filter: %v", err)
	}
	if _, err := program.Render(filterpkg.RenderOptions{Dialect: s.filterDialect()}); err != nil {
		return status.Errorf(codes.InvalidArgument, "invalid filter: %v", err)
	}

	spaceNames := map[string]struct{}{}
	if err := collectSpaceFilterNames(program.ConditionTree(), false, spaceNames); err != nil {
		return status.Errorf(codes.InvalidArgument, "invalid filter: %v", err)
	}
	folderNames := map[string]struct{}{}
	collectFolderFilterNames(program.ConditionTree(), folderNames)
	if len(folderNames) > maxFilterFolderNames {
		return status.Errorf(codes.InvalidArgument, "invalid filter: at most %d folders may be named", maxFilterFolderNames)
	}
	if len(spaceNames) == 0 && len(folderNames) == 0 {
		return nil
	}
	if user == nil {
		return status.Error(codes.Unauthenticated, "user not authenticated")
	}

	for _, name := range sortedFilterNames(spaceNames) {
		if _, err := s.resolveWritableSpaceByName(ctx, name, user.ID); err != nil {
			return err
		}
	}
	for _, name := range sortedFilterNames(folderNames) {
		if _, err := s.resolveFolderForUser(ctx, name, user); err != nil {
			return err
		}
	}
	return nil
}

func sortedFilterNames(names map[string]struct{}) []string {
	sorted := make([]string, 0, len(names))
	for name := range names {
		sorted = append(sorted, name)
	}
	slices.Sort(sorted)
	return sorted
}

// collectFolderFilterNames collects the folder names compared with the folder
// field, negated or not; a filter may only name folders its user can see.
func collectFolderFilterNames(condition filterpkg.Condition, names map[string]struct{}) {
	switch condition := condition.(type) {
	case *filterpkg.LogicalCondition:
		collectFolderFilterNames(condition.Left, names)
		collectFolderFilterNames(condition.Right, names)
	case *filterpkg.NotCondition:
		collectFolderFilterNames(condition.Expr, names)
	case *filterpkg.ComparisonCondition:
		if isFolderFieldRef(condition.Left) {
			addFolderFilterName(condition.Right, names)
		}
	case *filterpkg.InCondition:
		if isFolderFieldRef(condition.Left) {
			for _, value := range condition.Values {
				addFolderFilterName(value, names)
			}
		}
	default:
		// Other condition types cannot name a folder.
	}
}

func isFolderFieldRef(value filterpkg.ValueExpr) bool {
	field, ok := value.(*filterpkg.FieldRef)
	return ok && field.Name == "folder"
}

func addFolderFilterName(value filterpkg.ValueExpr, names map[string]struct{}) {
	literal, ok := value.(*filterpkg.LiteralValue)
	if !ok {
		return
	}
	if name, ok := literal.Value.(string); ok {
		names[name] = struct{}{}
	}
}

func collectSpaceFilterNames(condition filterpkg.Condition, negated bool, names map[string]struct{}) error {
	switch condition := condition.(type) {
	case *filterpkg.LogicalCondition:
		if err := collectSpaceFilterNames(condition.Left, negated, names); err != nil {
			return err
		}
		return collectSpaceFilterNames(condition.Right, negated, names)
	case *filterpkg.NotCondition:
		return collectSpaceFilterNames(condition.Expr, true, names)
	case *filterpkg.ComparisonCondition:
		if !valueReferencesSpace(condition.Left) && !valueReferencesSpace(condition.Right) {
			return nil
		}
		field, ok := condition.Left.(*filterpkg.FieldRef)
		if !ok || field.Name != "space" || negated || condition.Operator != filterpkg.CompareEq {
			return errors.New("space only supports a non-negated equality comparison")
		}
		literal, ok := condition.Right.(*filterpkg.LiteralValue)
		if !ok {
			return errors.New("space must be compared with a resource name or null")
		}
		if literal.Value == nil {
			return nil
		}
		name, ok := literal.Value.(string)
		if !ok {
			return errors.New("space must be compared with a resource name or null")
		}
		names[name] = struct{}{}
		return nil
	case *filterpkg.InCondition:
		if valueReferencesSpace(condition.Left) {
			return errors.New("space does not support the in operator")
		}
		if slices.ContainsFunc(condition.Values, valueReferencesSpace) {
			return errors.New("space does not support the in operator")
		}
	case *filterpkg.ElementInCondition:
		if condition.Field == "space" || valueReferencesSpace(condition.Element) {
			return errors.New("space does not support the in operator")
		}
	case *filterpkg.FieldPredicateCondition:
		if condition.Field == "space" {
			return errors.New("space must be compared with a resource name or null")
		}
	case *filterpkg.TextMatchCondition:
		if condition.Field == "space" {
			return errors.New("space does not support text matching")
		}
	case *filterpkg.RegexCondition:
		if condition.Field == "space" {
			return errors.New("space does not support regular expressions")
		}
	case *filterpkg.ListComprehensionCondition:
		if condition.Field == "space" {
			return errors.New("space does not support list operations")
		}
	default:
		// Other condition types cannot reference a space.
	}
	return nil
}

func valueReferencesSpace(value filterpkg.ValueExpr) bool {
	switch value := value.(type) {
	case *filterpkg.FieldRef:
		return value.Name == "space"
	case *filterpkg.FunctionValue:
		if slices.ContainsFunc(value.Args, valueReferencesSpace) {
			return true
		}
	case *filterpkg.FieldAccessorValue:
		return value.Field == "space"
	default:
		// Other value expressions cannot reference a space.
	}
	return false
}
